// Attachment routes: upload, read, delete, and the storage ceiling checks
// behind them. Extracted from api.server.js so the storage surface (inline
// upload, presigned ticket/register, download, delete) lives in one file with
// its own helpers instead of being interleaved with the rest of the API.
//
// The router and the shared helpers are passed in by api.server.js (`on`, the
// query helpers, permission checks), so registration order and behaviour are
// exactly what they were before the move. Route paths are unchanged.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { PROJECT_FILE_DEFAULTS, storageCaps } from "../storage-caps.js";
import { b2DeleteObject, b2HeadObject, b2Presign, storageDriver } from "../storage.server.js";
import { pickUploadDriver, stackTotalMb, uploadDriverStack } from "../storage-stack.js";
import { tigrisDeleteObject, tigrisHeadObject, tigrisPresign } from "../tigris.server.js";
import { idriveDeleteObject, idriveHeadObject, idrivePresign } from "../idrive.server.js";
import { storageFullMessage } from "../poc-links.js";

/**
 * Register the attachment routes on the router in `ctx`.
 *
 * ctx = { on, q, T, one, all, uid, fail, rulesFor, loadReport, need, permsOf,
 *         audit }
 *
 * The Supabase client is imported directly (a live binding), not passed in
 * through ctx: reading it at registration time would freeze the mock a test
 * installs before the module is evaluated.
 *
 * Returns the two helpers the rest of the API still calls: removeStoredObject
 * and signedAttachmentUrl.
 */
export function registerStorageRoutes(ctx) {
  const { on, q, T, one, all, uid, fail, rulesFor, loadReport, need, permsOf, audit } = ctx;
  const bytesWhere = async (column, value) => {
    const rows = await q(T("files").select("size").eq(column, value)).catch(() => []);
    return (rows || []).reduce((n, f) => n + Number(f.size || 0), 0);
  };
  const projectStorageBytes = async (pid) => bytesWhere("project_id", pid);

  // Everything one owner holds: the sum over the projects they created. A
  // ceiling on this cannot be moved from the UI - a project manager can lower a
  // project's own quota but not raise this one.
  const ownerStorageBytes = async (ownerId) => {
    const projects = await q(T("projects").select("id").eq("owner_id", ownerId)).catch(() => []);
    let total = 0;
    for (const p of projects || []) total += await projectStorageBytes(p.id);
    return total;
  };

  // The deployment-wide total: every file row. Paginated so a large table is
  // read in 1000-row pages rather than one unbounded response.
  const deploymentStorageBytes = async () => {
    const rows = await all(() => T("files").select("size").order("id"));
    return (rows || []).reduce((n, f) => n + Number(f.size || 0), 0);
  };

  const storageUsage = async (pid) => {
    const rules = await rulesFor(pid);
    const usedMb = Math.round(((await projectStorageBytes(pid)) / (1024 * 1024)) * 100) / 100;
    const quotaMb =
      Number(rules.storageQuotaMb) > 0
        ? Number(rules.storageQuotaMb)
        : PROJECT_FILE_DEFAULTS.storageQuotaMb;
    return {
      usedMb,
      quotaMb,
      pct: quotaMb ? Math.min(100, Math.round((usedMb / quotaMb) * 100)) : 0,
    };
  };

  /**
   * Why an upload of `extraBytes` would be refused, or '' when it fits.
   *
   * Four ceilings, checked in this order:
   *   1. the per-file limit (project setting, at most 25 MB)
   *   2. the project's own quota (project setting; 0 = not set)
   *   3. the deployment ceilings: one project, one owner, the whole deployment
   *      (server environment - see storage-caps.js; no project setting can raise
   *      them, and with the Backblaze driver the total default is 9000 MB)
   *
   * Existing files are never deleted for being over a ceiling and stay
   * downloadable: this only refuses a new upload.
   */
  const storageProblem = async (projectId, extraBytes) => {
    const rules = await rulesFor(projectId);
    const maxMb = Math.min(
      PROJECT_FILE_DEFAULTS.maxFileSizeMb,
      Number(rules.maxFileSizeMb) > 0
        ? Number(rules.maxFileSizeMb)
        : PROJECT_FILE_DEFAULTS.maxFileSizeMb,
    );
    if (extraBytes > maxMb * 1024 * 1024)
      return `Files must be under ${maxMb} MB (project setting)`;
    const usedProject = await projectStorageBytes(projectId);
    const quotaMb =
      Number(rules.storageQuotaMb) > 0
        ? Number(rules.storageQuotaMb)
        : PROJECT_FILE_DEFAULTS.storageQuotaMb;
    if (quotaMb && usedProject + extraBytes > quotaMb * 1024 * 1024) {
      return storageFullMessage(
        `This project has ${quotaMb} MB of storage and ${(Math.max(0, quotaMb * 1024 * 1024 - usedProject) / 1048576).toFixed(1)} MB is left. Raise the storage quota in Project settings or delete old files.`,
      );
    }
    // The deployment ceiling is the total across the whole stack: with B2 as the
    // primary the live budget already is the B2 allowance once B2 is the primary,
    // and the overflow bucket (Tigris) is usable inside that same ceiling, so no
    // second ceiling appears out of nowhere. See storage-stack.js.
    const caps = storageCaps(process.env, storageDriver(process.env));
    const stackTotal = stackTotalMb(process.env);
    const capsTotalBytes = Math.round(stackTotal * 1024 * 1024);
    if (usedProject + extraBytes > caps.projectBytes) {
      return storageFullMessage(
        "Attachment storage is full for this project: it has used the space it was given. New uploads are blocked until a file is deleted; existing files stay downloadable.",
      );
    }
    const ownerId =
      (await one(T("projects").select("owner_id").eq("id", projectId)).catch(() => null))
        ?.owner_id || "";
    if (ownerId) {
      const usedOwner = await ownerStorageBytes(ownerId);
      if (usedOwner + extraBytes > caps.ownerBytes) {
        return storageFullMessage(
          "Attachment storage is full for this account: across your projects you have used the space you were given. New uploads are blocked until a file is deleted; existing files stay downloadable.",
        );
      }
    }
    const usedTotal = await deploymentStorageBytes();
    if (usedTotal + extraBytes > capsTotalBytes) {
      return storageFullMessage(
        "Attachment storage is full on this deployment: every project together has used the space it was given. New uploads are blocked until a file is deleted; existing files stay downloadable.",
      );
    }
    return "";
  };

  /**
   * The driver a new upload of `extraBytes` should go to, given how much the
   * deployment already holds. The primary fills first; the overflow bucket (a
   * second configured object store) takes uploads once the primary's share of
   * the total is used. See pickUploadDriver in storage-stack.js.
   */
  const uploadDriverFor = async (extraBytes) => {
    const stack = uploadDriverStack(process.env);
    if (stack.length <= 1) return stack[0];
    const usedTotal = await deploymentStorageBytes();
    return pickUploadDriver(process.env, usedTotal, extraBytes);
  };

  /**
   * Re-check every ceiling after a row is written. Two uploads that pass the
   * pre-check at the same instant could otherwise both land: the second one to
   * commit sees the first one's bytes and rolls itself back, so the invariant
   * holds under parallel uploads too. Returns the problem text, or '' when the
   * upload fits.
   */
  const storageProblemAfterInsert = async (projectId) => storageProblem(projectId, 0);

  // Uploads for one project run one at a time inside this process, so the
  // read-check-write in storageProblem() and the insert cannot interleave: two
  // parallel uploads that would together cross a ceiling let the first through
  // and refuse the second, instead of both passing the pre-check. (Across
  // instances the post-insert check below is the guard.)
  const storageLocks = new Map();
  const withStorageLock = async (key, fn) => {
    const prev = storageLocks.get(key) || Promise.resolve();
    let release;
    const mine = new Promise((resolve) => {
      release = resolve;
    });
    const queued = prev.then(() => mine);
    storageLocks.set(key, queued);
    await prev.catch(() => {});
    try {
      return await fn();
    } finally {
      release();
      if (storageLocks.get(key) === queued) storageLocks.delete(key);
    }
  };

  on("POST", "/api/reports/:ref/files", async ({ user, params, body: b }) => {
    const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
    const rules = await rulesFor(r.project_id);
    const maxFiles =
      Number(rules.maxFilesPerReport) > 0
        ? Number(rules.maxFilesPerReport)
        : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
    const bytes = Buffer.from(String(b.b64 || "").replace(/^data:[^,]*,/, ""), "base64");
    if (!bytes.length) fail(400, "Empty file");
    const fileId = uid("f");
    const late = await withStorageLock(r.project_id, async () => {
      const problem = await storageProblem(r.project_id, bytes.length);
      if (problem) return problem;
      if ((await q(T("files").select("id").eq("report_id", r.id))).length >= maxFiles)
        return `Max ${maxFiles} files per report (project setting)`;
      await q(
        T("files").insert({
          id: fileId,
          project_id: r.project_id,
          report_id: r.id,
          name: String(b.name || "file").slice(0, 120),
          mime: String(b.mime || "application/octet-stream").slice(0, 100),
          b64: bytes.toString("base64"),
          size: bytes.length,
          uploaded_by: user.id,
        }),
      );
      const after = await storageProblemAfterInsert(r.project_id);
      if (after) {
        await q(T("files").delete().eq("id", fileId)).catch(() => {});
        return after;
      }
      return "";
    });
    if (late) fail(400, late);
    await audit(
      r.project_id,
      user.id,
      "Uploaded file " + String(b.name || "").slice(0, 40),
      r.ref_id,
    );
    return { ok: true };
  });
  // ---------------------------------------------------------------------------
  // Attachments larger than the API request ceiling (Vercel functions reject
  // bodies over 4.5 MB, so a 25 MB file can never arrive as base64 JSON).
  // The browser asks for a signed upload ticket, PUTs the bytes straight into
  // the private "attachments" bucket, then posts the metadata here. The server
  // still owns every limit: file size, per-report count and project quota are
  // checked at mint time and again when the row is written.
  // ---------------------------------------------------------------------------
  // The Supabase Storage bucket that holds attachments for rows uploaded before
  // an object store was configured. Every object-store row also records which
  // bucket it went into (files.storage_driver, migration 0014), because a
  // deployment with Backblaze B2 and Tigris spills uploads from the primary into
  // the overflow bucket:
  //   * writes - the first configured bucket with room (uploadDriverStack), so
  //              B2 first and Tigris when B2 has used its share of the total
  //   * reads  - the bucket named on the row; a row with no driver (legacy,
  //              inline or hand-inserted) falls back to trying each store
  //   * delete - the bucket named on the row, then Supabase, so a stale object
  //              is never left behind
  const ATTACHMENT_BUCKET = "attachments";
  const activeDriver = () => storageDriver(process.env);

  // One table for the three object stores: what to call it in a message, and the
  // three calls the API makes against it (sign a URL, read the real size, delete).
  // Everything that is not listed here is the legacy Supabase Storage path.
  const OBJECT_STORE = {
    b2: {
      label: "Backblaze B2",
      presign: b2Presign,
      head: b2HeadObject,
      del: b2DeleteObject,
    },
    tigris: {
      label: "Tigris",
      presign: tigrisPresign,
      head: tigrisHeadObject,
      del: tigrisDeleteObject,
    },
    idrive: {
      label: "IDrive e2",
      presign: idrivePresign,
      head: idriveHeadObject,
      del: idriveDeleteObject,
    },
  };
  const isObjectDriver = (d) => Object.prototype.hasOwnProperty.call(OBJECT_STORE, d);
  // The drivers that can hold a given row's object, most specific first.
  const rowDrivers = (row) => {
    const named = String(row?.storage_driver || "");
    if (named) return [named];
    return [...uploadDriverStack(process.env), "supabase"];
  };

  const newStoragePath = (projectId, reportId, name) => {
    const safe =
      String(name || "file")
        .replace(/[^A-Za-z0-9._-]+/g, "_")
        .slice(-60) || "file";
    return `${projectId}/${reportId}/${uid("f")}-${safe}`;
  };

  on("POST", "/api/reports/:ref/files/ticket", async ({ user, params, body: b }) => {
    const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
    const size = Number(b.size || 0);
    if (!Number.isFinite(size) || size <= 0) fail(400, "Empty file");
    const rules = await rulesFor(r.project_id);
    const maxFiles =
      Number(rules.maxFilesPerReport) > 0
        ? Number(rules.maxFilesPerReport)
        : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
    const problem = await storageProblem(r.project_id, size);
    if (problem) fail(400, problem);
    if ((await q(T("files").select("id").eq("report_id", r.id))).length >= maxFiles)
      fail(400, `Max ${maxFiles} files per report (project setting)`);
    const path = newStoragePath(r.project_id, r.id, b.name);
    // The stack decides which bucket takes this file: the primary until its own
    // allowance is used, then the overflow bucket. The chosen driver goes back to
    // the browser and is written on the row at register time.
    const driver = await uploadDriverFor(size);
    if (isObjectDriver(driver)) {
      const label = OBJECT_STORE[driver].label;
      const sign = OBJECT_STORE[driver].presign;
      let signedUrl = "";
      try {
        signedUrl = await sign("PUT", path, { expires: 900 });
      } catch {
        signedUrl = "";
      }
      if (!signedUrl)
        fail(
          500,
          `Attachment storage is not available - the ${label} settings could not sign an upload URL`,
        );
      // token stays empty: the browser PUTs to signedUrl directly, and the
      // register call below verifies the real object size with a signed HEAD.
      return { ok: true, driver, path, token: "", signedUrl };
    }
    const { data, error } = await supabaseAdmin.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUploadUrl(path);
    if (error || !data)
      fail(
        500,
        "Attachment storage is not available - apply the file storage migration and try again",
      );
    return {
      ok: true,
      driver,
      path: data.path || path,
      token: data.token,
      signedUrl: data.signedUrl || "",
    };
  });

  on("POST", "/api/reports/:ref/files/register", async ({ user, params, body: b }) => {
    const r = await loadReport(params.ref, user.id, "comment", { projectId: user.keyProject });
    const path = String(b.path || "");
    // The ticket that minted this path always starts with "<project>/<report>/".
    if (!path.startsWith(`${r.project_id}/${r.id}/`)) fail(400, "Unrecognised attachment path");
    const folder = path.slice(0, path.lastIndexOf("/"));
    const file = path.slice(path.lastIndexOf("/") + 1);
    // The ticket echoed the driver it signed for; accept that only when it is on
    // the stack, otherwise fall back to the primary. A forged driver cannot point
    // at a store that is not configured (and the HEAD below has to find the
    // object before the row is written).
    const stack = uploadDriverStack(process.env);
    const wanted = String(b.driver || "");
    const driver = stack.includes(wanted) ? wanted : stack[0];
    // Whatever the caller claimed at ticket time, find out what actually arrived
    // in the store that was told to hold it: a signed HEAD for B2 (the size comes
    // from the stored object, not from the browser) or a bucket listing for
    // Supabase Storage. A client that lies about size cannot register a smaller
    // number than the bytes it stored.
    let size = 0,
      mime = "";
    if (isObjectDriver(driver)) {
      const head = await OBJECT_STORE[driver].head(path);
      if (head) {
        size = head.size;
        mime = head.mime;
      }
    } else {
      const { data: listed, error: listErr } = await supabaseAdmin.storage
        .from(ATTACHMENT_BUCKET)
        .list(folder, { search: file, limit: 1 });
      const found = (listed || []).find((x) => x.name === file);
      if (listErr) fail(400, "The upload did not reach storage - try again");
      if (found) {
        size = Number(found.metadata?.size || 0);
        mime = String(found.metadata?.mimetype || "");
      }
    }
    if (!size) fail(400, "The upload did not reach storage - try again");
    const rules = await rulesFor(r.project_id);
    const maxFiles =
      Number(rules.maxFilesPerReport) > 0
        ? Number(rules.maxFilesPerReport)
        : PROJECT_FILE_DEFAULTS.maxFilesPerReport;
    const id = path.split("/").pop().split("-")[0] || uid("f");
    const late = await withStorageLock(r.project_id, async () => {
      const problem = await storageProblem(r.project_id, size);
      if (problem) return problem;
      if ((await q(T("files").select("id").eq("report_id", r.id))).length >= maxFiles)
        return `Max ${maxFiles} files per report (project setting)`;
      await q(
        T("files").insert({
          id,
          project_id: r.project_id,
          report_id: r.id,
          name: String(b.name || file).slice(0, 120),
          mime: String(b.mime || mime || "application/octet-stream").slice(0, 100),
          b64: "",
          size,
          uploaded_by: user.id,
          storage_path: path,
          // Which bucket holds these bytes. A row without it is a legacy
          // Supabase Storage row (or inline base64), so reads fall back there.
          storage_driver: driver === "supabase" ? "" : driver,
        }),
      );
      // The same read-check-write race as the inline route, across instances: a
      // parallel upload that lands between the check and the insert above must
      // not take the account or the deployment over a ceiling. If the post-insert
      // check sees a breach the object and row are rolled back.
      return await storageProblem(r.project_id, 0);
    });
    if (late) {
      await q(T("files").delete().eq("id", id)).catch(() => {});
      await removeStoredObject(path, driver).catch(() => {});
      fail(400, late);
    }
    await audit(
      r.project_id,
      user.id,
      "Uploaded file " + String(b.name || "").slice(0, 40),
      r.ref_id,
    );
    return { ok: true, id };
  });

  // Delete one stored object from whichever bucket holds it. `driver` is the row's
  // recorded bucket when it has one; for legacy rows (no driver recorded) every
  // configured store is tried and then Supabase, so an object from before a
  // driver switch is never left behind.
  async function removeStoredObject(path, driver = "") {
    if (!path) return;
    const named = String(driver || "");
    const targets = named
      ? [named]
      : uploadDriverStack(process.env).filter((d) => isObjectDriver(d));
    for (const d of targets) {
      if (!isObjectDriver(d)) continue;
      await OBJECT_STORE[d].del(path).catch(() => false);
    }
    // A row with a named object store has no Supabase copy, but a legacy object
    // may still sit there under the same path; the remove is a cheap no-op when
    // it is not.
    await supabaseAdmin.storage
      .from(ATTACHMENT_BUCKET)
      .remove([path])
      .catch(() => {});
  }

  on("GET", "/api/files/:id", async ({ user, params }) => {
    const f = await one(T("files").select("*").eq("id", params.id));
    if (!f) fail(404, "File not found");
    await need("view", f.project_id, user.id, "No access");
    const headers = {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(f.name)}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    };
    // Rows uploaded before the storage migration still carry an inline body.
    if (!f.storage_path) return new Response(Buffer.from(f.b64, "base64"), { headers });
    // Redirect to a one-minute signed URL: the bytes go straight from the store
    // to the browser, and Vercel's 4.5 MB response ceiling no longer applies.
    const signed = await signedAttachmentUrl(f.storage_path, f.storage_driver || "");
    if (!signed) fail(500, "Could not read this attachment from storage");
    return new Response(null, { status: 302, headers: { ...headers, Location: signed } });
  });

  // One-minute signed URL for a stored object. The row says which bucket holds
  // it (storage_driver); when it does not (a legacy row, or one uploaded before
  // the column existed) every configured store is checked and then Supabase, so
  // an old attachment still downloads wherever it lives.
  async function signedAttachmentUrl(path, driver = "") {
    const named = String(driver || "");
    const presignFrom = async (d) => {
      const store = OBJECT_STORE[d];
      if (!store) return "";
      const present = await store.head(path);
      if (!present) return "";
      try {
        return await store.presign("GET", path, { expires: 60 });
      } catch {
        return "";
      }
    };
    // A named object store is authoritative: if the object is gone there, do not
    // fall through to a different bucket that may share the same key format.
    if (isObjectDriver(named)) return presignFrom(named);
    if (!named) {
      for (const d of uploadDriverStack(process.env)) {
        if (!isObjectDriver(d)) continue;
        const url = await presignFrom(d);
        if (url) return url;
      }
    }
    const { data, error } = await supabaseAdmin.storage
      .from(ATTACHMENT_BUCKET)
      .createSignedUrl(path, 60);
    return error || !data?.signedUrl ? "" : data.signedUrl;
  }
  on("DELETE", "/api/files/:id", async ({ user, params }) => {
    const f = await one(
      T("files").select("id,project_id,uploaded_by,storage_path").eq("id", params.id),
    );
    if (!f) fail(404, "File not found");
    const perms = await permsOf(f.project_id, user.id);
    if (!perms.includes("view") || (!perms.includes("manage_assets") && f.uploaded_by !== user.id))
      fail(403, "Only the uploader or a manager can delete files");
    await q(T("files").delete().eq("id", f.id));
    if (f.storage_path)
      await removeStoredObject(f.storage_path, f.storage_driver || "").catch(() => {});
    return { ok: true };
  });

  return { removeStoredObject, signedAttachmentUrl };
}

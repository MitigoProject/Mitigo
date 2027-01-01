import { supabase } from "@/integrations/supabase/client";
import { getGuestSession, guestRequest, guestFileBlob } from "./guest.js";

const authHeaders = async () => {
  try {
    const out = await Promise.race([
      supabase.auth.getSession(),
      new Promise((res) => setTimeout(() => res(null), 3000)),
    ]);
    return out?.data?.session ? { Authorization: `Bearer ${out.data.session.access_token}` } : {};
  } catch {
    return {};
  }
};
const send = async (method, url, body) => {
  if (getGuestSession()) return guestRequest(method, url, body || {});
  const headers = await authHeaders();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let out = null;
  try {
    out = await r.json();
  } catch {}
  if (!r.ok) throw new Error(out?.error || `Request failed (${r.status})`);
  return out;
};
export const api = {
  get: (u) => send("GET", u),
  post: (u, body) => send("POST", u, body || {}),
  patch: (u, body) => send("PATCH", u, body || {}),
  del: (u, body) => send("DELETE", u, body || {}),
};
export const fetchFile = async (file) => {
  if (getGuestSession()) return guestFileBlob(file.id);
  const r = await fetch(`/api/files/${file.id}`, { headers: await authHeaders() });
  if (!r.ok) throw new Error(`Could not download ${file.name}`);
  return r.blob();
};
export const downloadFile = async (file) => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await fetchFile(file));
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
// Files above this size cannot travel through the API as base64 JSON: Vercel
// functions reject bodies over 4.5 MB, and base64 adds a third again. Anything
// bigger goes straight from the browser to attachment storage with a signed
// ticket, and the API only stores the metadata row. The ticket says which
// driver is active: a presigned PUT URL for the object stores (Tigris,
// Backblaze B2 or IDrive e2), or a token for Supabase Storage's uploadToSignedUrl (the
// legacy driver, used until an object store is configured).
export const DIRECT_UPLOAD_OVER = 2_000_000;
// Drivers whose ticket carries a presigned PUT URL instead of a Supabase token.
const PRESIGNED_DRIVERS = new Set(["b2", "tigris", "idrive"]);
const directUpload = async (refId, file) => {
  const ticket = await send("POST", `/api/reports/${refId}/files/ticket`, {
    name: file.name,
    size: file.size,
  });
  if (!ticket.path) throw new Error("Attachment storage is not configured");
  if (PRESIGNED_DRIVERS.has(ticket.driver)) {
    if (!ticket.signedUrl) throw new Error("Attachment storage is not configured");
    // PUT the bytes straight to the presigned URL: the storage keys stay on the
    // server, and the bucket's CORS rule allows this origin.
    const res = await fetch(ticket.signedUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream" },
      body: file,
    });
    if (!res.ok) throw new Error("Upload failed - try again or use a smaller file");
    return send("POST", `/api/reports/${refId}/files/register`, {
      path: ticket.path,
      driver: ticket.driver,
      name: file.name,
      mime: file.type || "application/octet-stream",
    });
  }
  if (!ticket.token) throw new Error("Attachment storage is not configured");
  // uploadToSignedUrl uses the project's own signed upload endpoint, so the
  // bytes never pass through the Mitigo API and the request ceiling does not
  // apply.
  const { error } = await supabase.storage
    .from("attachments")
    .uploadToSignedUrl(ticket.path, ticket.token, file, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });
  if (error) throw new Error("Upload failed - try again or use a smaller file");
  return send("POST", `/api/reports/${refId}/files/register`, {
    path: ticket.path,
    name: file.name,
    mime: file.type || "application/octet-stream",
  });
};
// Upload a file, or return `null` (and explain why) when the deployment is
// out of attachment space. A 4xx refusal that mentions storage is not a bug:
// the report can still carry a Google Drive / OneDrive link instead, so the
// caller shows the storage-full help rather than a bare red error.
export const uploadAttachment = async (refId, file) => {
  try {
    if (getGuestSession() || file.size <= DIRECT_UPLOAD_OVER) {
      const dataUrl = await fileToB64(file);
      return await send("POST", `/api/reports/${refId}/files`, {
        name: file.name,
        mime: file.type || "application/octet-stream",
        b64: dataUrl.split(",")[1] || "",
      });
    }
    return await directUpload(refId, file);
  } catch (e) {
    if (isStorageFull(e)) return null;
    throw e;
  }
};

/** True when an upload error is a storage ceiling rather than a failed upload. */
export const isStorageFull = (e) =>
  /storage (limit|is full)|of storage|storage quota|storage is full|deployment can hold|owner can hold|project can hold/i.test(
    String(e?.message || ""),
  );

/** The one place the "storage is full, share a link instead" advice lives, so
 *  the report editor and the chat attach button say the same thing. */
export const STORAGE_FULL_ADVICE =
  "Storage is full, so new uploads are blocked - existing files stay stored and downloadable. " +
  "Share the evidence as a link instead: paste a Google Drive (drive.google.com) or OneDrive " +
  "(1drv.ms / onedrive.live.com) link into the Proof-of-concept file links field on the report, " +
  "or any free https host you control (Dropbox, Mega, a private S3 bucket with a presigned link). " +
  "Mitigo stores the link only and never downloads the file. Deleting old attachments in the " +
  "Storage card frees space straight away.";
export const fileToB64 = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

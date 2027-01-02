// Upload one database backup file to an S3-compatible bucket (Filebase by
// default) over AWS Signature Version 4, then trim old backups.
//
//   node scripts/db-backup-put.mjs --file dump.pgc --key 2027-01-02.pgc --prune-keep 8
//
// This is the storage half of .github/workflows/db-backup.yml. It is a script
// rather than a few `aws s3 cp` lines because the workflow then needs no AWS
// CLI installed and no npm install at all: the signer is written against
// node:crypto, so the only requirements are Node 20+ and the secrets. Signing
// by hand also keeps the exact failure messages in one place, in plain words.
//
// Settings come from flags, falling back to environment variables:
//
//   FILEBASE_BUCKET        bucket name (keep the bucket private)
//   FILEBASE_KEY_ID        access key id
//   FILEBASE_SECRET_KEY    secret access key
//   FILEBASE_ENDPOINT      default https://s3.filebase.io
//   FILEBASE_REGION        default auto (Filebase accepts the literal auto)
//   FILEBASE_PREFIX        default mitigo-db; the folder keys are filed under
//
// Path-style URLs (https://<endpoint>/<bucket>/<key>) are used on purpose:
// Filebase, Backblaze B2, MinIO and R2 accept them, and they keep working if
// a bucket name ever contains a dot (which breaks virtual-hosted TLS).
//
// One PUT, not multipart. Filebase caps a single PutObject at 5 GB and the
// Supabase free database is capped at 500 MB, so multipart would only add
// failure modes. A failed upload leaves no partial object behind.
//
// No credential is ever printed. On error the script exits 1 with one
// plain-language line naming the setting to check.

import { createHash, createHmac } from "node:crypto";
import { open } from "node:fs/promises";
import { resolve } from "node:path";

const KEY_SEGMENT = (s) =>
  encodeURIComponent(String(s)).replace(
    /[!'()*]/g,
    (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase(),
  );

export function parseArgs(argv, env = process.env) {
  const out = {
    endpoint: (env["FILEBASE_ENDPOINT"] || "https://s3.filebase.io").replace(/\/+$/, ""),
    region: env["FILEBASE_REGION"] || "auto",
    bucket: env["FILEBASE_BUCKET"] || "",
    accessKeyId: env["FILEBASE_KEY_ID"] || "",
    secretKey: env["FILEBASE_SECRET_KEY"] || "",
    prefix: (env["FILEBASE_PREFIX"] || "mitigo-db").replace(/^\/+|\/+$/g, ""),
    contentType: "application/octet-stream",
    file: "",
    key: "",
    pruneKeep: 0,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      if (!out.file) out.file = a;
      else if (!out.key) out.key = a;
      continue;
    }
    const name = a.slice(2);
    const value = argv[++i] ?? "";
    if (name === "file") out.file = value;
    else if (name === "key") out.key = value;
    else if (name === "prefix") out.prefix = value.replace(/^\/+|\/+$/g, "");
    else if (name === "endpoint") out.endpoint = value.replace(/\/+$/, "");
    else if (name === "bucket") out.bucket = value;
    else if (name === "region") out.region = value || "auto";
    else if (name === "access-key") out.accessKeyId = value;
    else if (name === "secret-key") out.secretKey = value;
    else if (name === "content-type") out.contentType = value;
    else if (name === "prune-keep") out.pruneKeep = Math.max(0, Number(value) || 0);
    else throw new Error(`Unknown option --${name}`);
  }
  return out;
}

/** Validate every setting at once so a missing secret is named, never a stack trace. */
export function checkArgs(args) {
  const missing = [];
  if (!args.endpoint) missing.push("FILEBASE_ENDPOINT");
  else if (!/^https:\/\//.test(args.endpoint))
    missing.push("FILEBASE_ENDPOINT (must start with https://)");
  if (!args.bucket) missing.push("FILEBASE_BUCKET");
  if (!args.accessKeyId) missing.push("FILEBASE_KEY_ID");
  if (!args.secretKey) missing.push("FILEBASE_SECRET_KEY");
  if (!args.file) missing.push("--file");
  if (!args.key) missing.push("--key");
  if (missing.length) throw new Error("Missing or invalid settings: " + missing.join(", "));
  return args;
}

/** Path-style object URL plus any query parameters (sorted so the signature is stable). */
export function objectUrl(endpoint, bucket, key, query = {}) {
  const clean = String(key || "").replace(/^\/+/, "");
  const base = endpoint.replace(/\/+$/, "");
  const path =
    "/" + KEY_SEGMENT(bucket) + (clean ? "/" + clean.split("/").map(KEY_SEGMENT).join("/") : "");
  const qs = Object.keys(query)
    .sort()
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(query[k]))
    .join("&");
  return base + path + (qs ? "?" + qs : "");
}

// Single-pass XML entity decoding for the one program that reads XML here
// (S3 ListObjectsV2). Decoding each entity with its own chained replace would
// turn "&amp;lt;" into "<" instead of the literal "&lt;", so every match is
// mapped once.
const XML_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodeXml = (text) =>
  String(text).replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => XML_ENTITIES[name]);

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

/**
 * Sign one request with SigV4. Returns the headers object to send (including
 * Authorization and x-amz-date). `body` may be a Buffer, a string or empty.
 * Mirrors s3Sign in src/mitigo/api.server.js, which signs the app's own S3
 * backup destinations the same way.
 */
export function signRequest(args, method, url, body = "", extraHeaders = {}) {
  const u = new URL(url);
  const bodyHash = sha256Hex(body || "");
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const region = args.region && args.region !== "auto" ? args.region : "us-east-1";
  const lower = {};
  for (const [k, v] of Object.entries({
    host: u.host,
    "x-amz-content-sha256": bodyHash,
    "x-amz-date": amzDate,
    ...extraHeaders,
  })) {
    lower[k.toLowerCase()] = String(v).trim().replace(/\s+/g, " ");
  }
  const signed = Object.keys(lower).sort();
  const canonical = [
    method.toUpperCase(),
    u.pathname,
    u.search.replace(/^\?/, ""),
    ...signed.map((k) => `${k}:${lower[k]}`),
    "",
    signed.join(";"),
    bodyHash,
  ].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonical)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac("AWS4" + args.secretKey, dateStamp), region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(toSign).digest("hex");
  return {
    ...lower,
    Authorization: `AWS4-HMAC-SHA256 Credential=${args.accessKeyId}/${scope}, SignedHeaders=${signed.join(";")}, Signature=${signature}`,
  };
}

function failure(status, kind) {
  const hint =
    status === 403
      ? "Access denied - check the key id, secret key and bucket name."
      : status === 404
        ? "Bucket not found - check the bucket name and endpoint."
        : status === 413
          ? "The backup is larger than this bucket accepts in one upload."
          : "Storage answered with an error.";
  return `Backup ${kind} failed: HTTP ${status}. ${hint}`;
}

async function request(args, method, url, { body = "", headers = {}, fetchImpl = fetch } = {}) {
  const signed = signRequest(args, method, url, body, headers);
  try {
    return await fetchImpl(url, { method, body: body || undefined, headers: signed });
  } catch (e) {
    // fetch() only says "fetch failed". Name what was actually attempted.
    const host = (() => {
      try {
        return new URL(url).host;
      } catch {
        return url;
      }
    })();
    const why =
      e && e.name === "AbortError"
        ? "the request timed out"
        : e && e.cause && e.cause.code
          ? e.cause.code
          : (e && e.message) || "unknown error";
    throw new Error(
      "Backup request to " +
        host +
        " failed (" +
        why +
        "). Check the endpoint, your network, and that the bucket exists.",
    );
  }
}

/**
 * Read the backup file through one open handle.
 *
 * The bytes that get uploaded come from a single read of a single descriptor,
 * so what is signed and sent is exactly what was on disk when the read began;
 * there is no second look at the path in between. The file is opened for
 * reading only and is never written by this script.
 *
 * Accepted by design (codeql js/file-access-to-http): the file is the database
 * dump this command was asked to upload, and it goes only to the S3-compatible
 * endpoint named in FILEBASE_ENDPOINT, which checkArgs forces to https. There
 * is no second destination and no request-derived URL.
 */
// codeql[js/file-access-to-http]: local dump to the configured https bucket.
async function readBackupBytes(path) {
  const handle = await open(path, "r");
  try {
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

/** PUT the file. Returns status, ETag, byte count and stored key. */
export async function putFile(args, { fetchImpl = fetch } = {}) {
  const body = await readBackupBytes(resolve(args.file));
  const key = (args.prefix ? args.prefix + "/" : "") + args.key.replace(/^\/+/, "");
  const url = objectUrl(args.endpoint, args.bucket, key);
  const res = await request(args, "PUT", url, {
    body,
    headers: { "content-type": args.contentType || "application/octet-stream" },
    fetchImpl,
  });
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw new Error(failure(res.status, "upload") + (detail ? "\n" + detail : ""));
  }
  return { status: res.status, etag: res.headers.get("etag") || "", bytes: body.length, key };
}

/** Every object key under the configured prefix (following continuation tokens). */
export async function listKeys(args, { fetchImpl = fetch } = {}) {
  const keys = [];
  let token = "";
  for (let page = 0; page < 20; page++) {
    const query = { "list-type": "2", "max-keys": "1000" };
    if (args.prefix) query["prefix"] = args.prefix + "/";
    if (token) query["continuation-token"] = token;
    const url = objectUrl(args.endpoint, args.bucket, "", query);
    const res = await request(args, "GET", url, { fetchImpl });
    if (!res.ok) throw new Error(failure(res.status, "listing"));
    const xml = await res.text();
    for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(decodeXml(m[1]));
    const next = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml);
    if (!/<IsTruncated>true<\/IsTruncated>/.test(xml) || !next) break;
    token = next[1];
  }
  return keys;
}

/** Delete one object. Returns true when the object is gone (404 counts as gone). */
export async function deleteKey(args, key, { fetchImpl = fetch } = {}) {
  const res = await request(args, "DELETE", objectUrl(args.endpoint, args.bucket, key), {
    fetchImpl,
  });
  if (res.ok || res.status === 404) return true;
  throw new Error(failure(res.status, "delete"));
}

/**
 * Keep the newest `keep` backups under the prefix and delete the rest. Keys
 * carry their UTC timestamp, so sorting as strings is chronological.
 */
export async function prune(args, keep, { fetchImpl = fetch } = {}) {
  if (!keep || keep < 1) return { kept: [], deleted: [] };
  const keys = (await listKeys(args, { fetchImpl })).slice().sort().reverse();
  const kept = keys.slice(0, keep);
  const deleted = [];
  for (const key of keys.slice(keep)) {
    await deleteKey(args, key, { fetchImpl });
    deleted.push(key);
  }
  return { kept, deleted };
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === resolve("scripts/db-backup-put.mjs");

if (invokedDirectly) {
  try {
    const args = checkArgs(parseArgs(process.argv.slice(2)));
    const out = await putFile(args);
    console.log(`Uploaded ${out.bytes} bytes to ${out.key} (HTTP ${out.status})`);
    if (out.etag) console.log(`ETag ${out.etag}`);
    if (args.pruneKeep) {
      const { kept, deleted } = await prune(args, args.pruneKeep);
      console.log(`Kept ${kept.length} backup(s), removed ${deleted.length} older one(s)`);
    }
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}

// Backblaze B2 attachment storage over its S3-compatible API.
//
// Supabase holds the database and the user data; attachment bytes belong in
// object storage. Setting MITIGO_STORAGE_DRIVER=b2 moves NEW uploads to a
// Backblaze B2 bucket (B2_KEY_ID, B2_APP_KEY, B2_BUCKET, B2_ENDPOINT,
// B2_REGION), MITIGO_STORAGE_DRIVER=tigris moves them to Tigris (see
// tigris.server.js) and MITIGO_STORAGE_DRIVER=idrive moves them to IDrive e2
// (see idrive.server.js), while every attachment already stored elsewhere stays
// readable where it is. Unset (or anything else) keeps the legacy Supabase
// Storage path so an existing deployment does not break.
//
// The browser never sees the B2 keys. The server signs short-lived URLs with
// AWS Signature Version 4 (aws4fetch) against a bucket-scoped application key:
//
//   * upload   - a presigned PUT URL, so the bytes go from the browser straight
//                to B2 and never pass through a Vercel function body
//   * download - a presigned GET URL, 60 seconds, behind the same session
//                check and 302 as the Supabase path
//   * register - a signed HEAD to read the real object size (a client can lie
//                about the size it requests a ticket for, so the server
//                measures the stored object before writing the row)
//   * delete   - a signed DELETE when a file is removed or its report purged
//
// A bucket CORS rule must allow PUT/GET/HEAD/DELETE from the app origin; the
// exact command is in the pull request that added this file.

import { AwsClient } from "aws4fetch";

import { idriveConfigured } from "./idrive.server.js";
import { tigrisConfigured } from "./tigris.server.js";

const BUCKET_SEGMENT = (s) => encodeURIComponent(String(s));

/** Read the B2 settings from the environment. Never logs the secret. */
export function b2Config(env = process.env) {
  const keyId = String(env["B2_KEY_ID"] || "").trim();
  const appKey = String(env["B2_APP_KEY"] || "").trim();
  const bucket = String(env["B2_BUCKET"] || "").trim();
  const endpoint = String(env["B2_ENDPOINT"] || "")
    .trim()
    .replace(/\/+$/, "");
  const region = String(env["B2_REGION"] || "").trim() || "us-west-004";
  return {
    keyId,
    appKey,
    bucket,
    endpoint,
    region,
    complete: !!(keyId && appKey && bucket && /^https:\/\/[^/\s]+$/i.test(endpoint)),
  };
}

/**
 * Which storage driver new uploads use. "b2" activates Backblaze (all five
 * settings must be present), "tigris" activates Tigris (its four settings must
 * be present), "idrive" activates IDrive e2 (its four settings must be
 * present); anything else keeps the Supabase driver, so a half-finished switch
 * cannot break uploads.
 */
export function storageDriver(env = process.env) {
  const want = String(env["MITIGO_STORAGE_DRIVER"] || "")
    .trim()
    .toLowerCase();
  if (want === "b2") return b2Config(env).complete ? "b2" : "supabase";
  if (want === "tigris") return tigrisConfigured(env) ? "tigris" : "supabase";
  if (want === "idrive") return idriveConfigured(env) ? "idrive" : "supabase";
  return "supabase";
}

/** The public origin of the B2 endpoint, for the Content-Security-Policy. */
export function b2Origin(env = process.env) {
  const cfg = b2Config(env);
  if (!cfg.complete) return "";
  try {
    return new URL(cfg.endpoint).origin;
  } catch {
    return "";
  }
}

const objectUrl = (cfg, path) =>
  `${cfg.endpoint}/${BUCKET_SEGMENT(cfg.bucket)}/${String(path).split("/").map(BUCKET_SEGMENT).join("/")}`;

const clientFor = (cfg) =>
  new AwsClient({
    accessKeyId: cfg.keyId,
    secretAccessKey: cfg.appKey,
    service: "s3",
    region: cfg.region,
    // One retry, not aws4fetch's default ten: an interactive upload/download
    // must fail in seconds, not sit behind a long backoff.
    retries: 1,
    initRetryMs: 100,
  });

/**
 * A presigned URL for one object. `expires` is seconds (1 to 604800; B2 caps
 * at 7 days). The signature is in the query string, so the URL works from a
 * browser without exposing the application key.
 */
export async function b2Presign(method, path, { expires = 900, env = process.env } = {}) {
  const cfg = b2Config(env);
  if (!cfg.complete) throw new Error("Backblaze B2 is not configured");
  const url = new URL(objectUrl(cfg, path));
  url.searchParams.set("X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.round(expires)))));
  const signed = await clientFor(cfg).sign(url.toString(), {
    method,
    aws: { signQuery: true },
  });
  return signed.url.toString();
}

/** The stored object's real size and content type, or null when absent. */
export async function b2HeadObject(path, { env = process.env } = {}) {
  const cfg = b2Config(env);
  if (!cfg.complete) return null;
  try {
    const res = await clientFor(cfg).fetch(objectUrl(cfg, path), { method: "HEAD" });
    if (!res.ok) return null;
    const size = Number(res.headers.get("content-length") || 0);
    if (!Number.isFinite(size) || size <= 0) return null;
    return { size, mime: res.headers.get("content-type") || "application/octet-stream" };
  } catch {
    return null;
  }
}

/** Delete one object. Resolves false instead of throwing. */
export async function b2DeleteObject(path, { env = process.env } = {}) {
  const cfg = b2Config(env);
  if (!cfg.complete) return false;
  try {
    const res = await clientFor(cfg).fetch(objectUrl(cfg, path), { method: "DELETE" });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

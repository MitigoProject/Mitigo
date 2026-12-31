// Tigris (Fly.io object storage, S3-compatible) attachment storage.
//
// Supabase holds the database and the user data (auth, profiles). Attachment
// bytes belong in object storage: set MITIGO_STORAGE_DRIVER=tigris and new
// uploads go to a Tigris bucket (TIGRIS_ACCESS_KEY_ID, TIGRIS_SECRET_ACCESS_KEY,
// TIGRIS_BUCKET, TIGRIS_ENDPOINT - the endpoint defaults to
// https://t3.storage.dev) while every attachment already stored elsewhere stays
// readable where it is.
//
// The browser never sees the Tigris keys. The server signs short-lived URLs
// with AWS Signature Version 4 (aws4fetch) against a bucket-scoped key:
//
//   * upload   - a presigned PUT URL, so the bytes go from the browser straight
//                to Tigris and never pass through a Vercel function body
//   * download - a presigned GET URL, 60 seconds, behind the same session
//                check and 302 as every other driver
//   * register - a signed HEAD to read the real object size (a client can lie
//                about the size it requests a ticket for, so the server
//                measures the stored object before writing the row)
//   * delete   - a signed DELETE when a file is removed or its report purged
//
// Tigris rejects path-style URLs (https://t3.storage.dev/<bucket>/<key>) with a
// 403 for buckets created after 2025-02-19, so every object URL is
// virtual-hosted: https://<bucket>.t3.storage.dev/<key>. That only works for
// bucket names without a dot, so a dotted bucket is treated as an incomplete
// configuration and the driver does not activate.
//
// A bucket CORS rule must allow PUT/GET/HEAD/DELETE from the app origin.

import { AwsClient } from "aws4fetch";

const KEY_SEGMENT = (s) => encodeURIComponent(String(s));

const DEFAULT_ENDPOINT = "https://t3.storage.dev";
// Tigris is multi-region and always signs with the literal region "auto".
const TIGRIS_REGION = "auto";

/** Read the Tigris settings from the environment. Never logs the secret. */
export function tigrisConfig(env = process.env) {
  const keyId = String(env["TIGRIS_ACCESS_KEY_ID"] || "").trim();
  const secret = String(env["TIGRIS_SECRET_ACCESS_KEY"] || "").trim();
  const bucket = String(env["TIGRIS_BUCKET"] || "").trim();
  const endpoint = (String(env["TIGRIS_ENDPOINT"] || "").trim() || DEFAULT_ENDPOINT).replace(
    /\/+$/,
    "",
  );
  let host = "";
  try {
    host = endpoint ? new URL(endpoint).host : "";
  } catch {
    host = "";
  }
  // A dot in the bucket name breaks virtual-hosted addressing (the TLS
  // wildcard does not cover it), and a non-https endpoint is never accepted.
  const bucketOk =
    !!bucket && !bucket.includes(".") && /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/i.test(bucket);
  return {
    keyId,
    secret,
    bucket,
    endpoint,
    host,
    region: TIGRIS_REGION,
    complete: !!(keyId && secret && bucketOk && /^https:\/\/[^/\s]+$/i.test(endpoint) && host),
  };
}

/**
 * Whether the Tigris driver is configured at all. storageDriver() in
 * storage.server.js decides which driver uploads actually use.
 */
export const tigrisConfigured = (env = process.env) => tigrisConfig(env).complete;

/**
 * The origin the browser uploads to (virtual-hosted bucket: the bucket is a
 * subdomain, not a path segment). Empty unless the configuration is complete,
 * so the Content-Security-Policy is unchanged for every other deployment.
 */
export function tigrisOrigin(env = process.env) {
  const cfg = tigrisConfig(env);
  if (!cfg.complete) return "";
  return `https://${cfg.bucket}.${cfg.host}`;
}

const objectUrl = (cfg, path) =>
  `${tigrisOrigin(cfg) || `https://${cfg.bucket}.${cfg.host}`}/${String(path)
    .split("/")
    .map(KEY_SEGMENT)
    .join("/")}`;

const clientFor = (cfg) =>
  new AwsClient({
    accessKeyId: cfg.keyId,
    secretAccessKey: cfg.secret,
    service: "s3",
    region: cfg.region,
    // One retry, not aws4fetch's default ten: an interactive upload/download
    // must fail in seconds, not sit behind a long backoff.
    retries: 1,
    initRetryMs: 100,
  });

/**
 * A presigned URL for one object. `expires` is seconds. The signature is in
 * the query string, so the URL works from a browser without exposing the
 * access key.
 */
export async function tigrisPresign(method, path, { expires = 900, env = process.env } = {}) {
  const cfg = tigrisConfig(env);
  if (!cfg.complete) throw new Error("Tigris is not configured");
  const url = new URL(objectUrl(cfg, path));
  url.searchParams.set("X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.round(expires)))));
  const signed = await clientFor(cfg).sign(url.toString(), {
    method,
    aws: { signQuery: true },
  });
  return signed.url.toString();
}

/** The stored object's real size and content type, or null when absent. */
export async function tigrisHeadObject(path, { env = process.env } = {}) {
  const cfg = tigrisConfig(env);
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
export async function tigrisDeleteObject(path, { env = process.env } = {}) {
  const cfg = tigrisConfig(env);
  if (!cfg.complete) return false;
  try {
    const res = await clientFor(cfg).fetch(objectUrl(cfg, path), { method: "DELETE" });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

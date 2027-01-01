// IDrive e2 (S3-compatible) attachment storage.
//
// The third bucket in the stack. IDrive e2 gives every account a free 10 GB
// bucket, addressed by a cluster hostname that is unique to the region the
// bucket lives in, for example https://q9z7.va.idrivee2-31.com. The bucket is
// a path segment (path-style addressing, the shape Backblaze B2 also uses), so
// one code path covers both:
//
//   upload   - a presigned PUT URL, straight from the browser to e2
//   download - a presigned GET URL, 60 seconds, behind the same session check
//   register - a signed HEAD to read the real object size
//   delete   - a signed DELETE when a file is removed or its report purged
//
// IDrive e2 ignores the SigV4 region for routing (the endpoint host carries the
// region) but still needs one for the signature, so it defaults to us-east-1
// and can be overridden with IDRIVE_E2_REGION. A bucket CORS rule must allow
// PUT/GET/HEAD/DELETE from the app origin.

import { AwsClient } from "aws4fetch";

const SEGMENT = (s) => encodeURIComponent(String(s));

/** Read the IDrive e2 settings from the environment. Never logs the secret. */
export function idriveConfig(env = process.env) {
  const keyId = String(env["IDRIVE_E2_ACCESS_KEY_ID"] || "").trim();
  const secret = String(env["IDRIVE_E2_SECRET_ACCESS_KEY"] || "").trim();
  const bucket = String(env["IDRIVE_E2_BUCKET"] || "").trim();
  const endpoint = String(env["IDRIVE_E2_ENDPOINT"] || "")
    .trim()
    .replace(/\/+$/, "");
  const region = String(env["IDRIVE_E2_REGION"] || "").trim() || "us-east-1";
  return {
    keyId,
    secret,
    bucket,
    endpoint,
    region,
    complete: !!(keyId && secret && bucket && /^https:\/\/[^/\s]+$/i.test(endpoint)),
  };
}

/** Whether the IDrive e2 driver is configured at all. */
export const idriveConfigured = (env = process.env) => idriveConfig(env).complete;

/** The origin the browser uploads to, for the Content-Security-Policy. */
export function idriveOrigin(env = process.env) {
  const cfg = idriveConfig(env);
  if (!cfg.complete) return "";
  try {
    return new URL(cfg.endpoint).origin;
  } catch {
    return "";
  }
}

const objectUrl = (cfg, path) =>
  `${cfg.endpoint}/${SEGMENT(cfg.bucket)}/${String(path).split("/").map(SEGMENT).join("/")}`;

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

/** A presigned URL for one object, with the signature in the query string. */
export async function idrivePresign(method, path, { expires = 900, env = process.env } = {}) {
  const cfg = idriveConfig(env);
  if (!cfg.complete) throw new Error("IDrive e2 is not configured");
  const url = new URL(objectUrl(cfg, path));
  url.searchParams.set("X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.round(expires)))));
  const signed = await clientFor(cfg).sign(url.toString(), {
    method,
    aws: { signQuery: true },
  });
  return signed.url.toString();
}

/** The stored object's real size and content type, or null when absent. */
export async function idriveHeadObject(path, { env = process.env } = {}) {
  const cfg = idriveConfig(env);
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
export async function idriveDeleteObject(path, { env = process.env } = {}) {
  const cfg = idriveConfig(env);
  if (!cfg.complete) return false;
  try {
    const res = await clientFor(cfg).fetch(objectUrl(cfg, path), { method: "DELETE" });
    return res.ok || res.status === 404;
  } catch {
    return false;
  }
}

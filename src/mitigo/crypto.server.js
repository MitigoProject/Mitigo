import crypto from "node:crypto";

const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const V2_PREFIX = "v2.";
// Pre-v2 ciphertexts were sealed under a key derived from MITIGO_ENCRYPTION_KEY
// with a single fast hash instead of scrypt. A blob written that way can only
// be opened with that same derivation, so this compatibility read has to stay
// for as long as a workspace may still hold one - but nothing is ever written
// under it again:
//
//   * encryptText always derives a fresh per-message scrypt key,
//   * sealLegacy turns a pre-v2 row into a v2 blob when it is read, and
//     api.server.js writes that back, so rows migrate as they are touched, and
//   * the derivation lives here, inside decryptText's compatibility branch,
//     rather than in a general helper that other code could reach for.
//
const legacyKey = (passphrase) => crypto.createHash("sha256").update(passphrase).digest();

export function passphraseStrength(passphrase) {
  const p = String(passphrase || "");
  const distinct = new Set(p).size;
  return {
    length: p.length,
    distinct,
    ok: p.length >= 32,
    strong: p.length >= 48 && distinct >= 10,
  };
}

function deriveKeyV2(passphrase, salt) {
  return cachedOrDerive(passphrase, salt);
}

// scrypt is deliberately expensive (N=32768 ~ 90-100 ms of a single CPU core).
// It is a *key derivation* cost, not a per-value cost: the key for a given
// (passphrase, salt) is fixed, so the same value was derived again on every
// page load. Deriving it once and caching it turns /api/state from seconds
// (one derive per asset credential note) into milliseconds.
//
// A derived key is stable for the life of the process, so the cache is bounded
// by *time* as well as by count: a workspace with more encrypted assets than
// KEY_CACHE_MAX still pays the derivation once per TTL window instead of once
// per request.
//
// Keyed by the passphrase (already resident in process.env for the life of the
// process) and then by the salt - no digest of the secret is kept anywhere, and
// nothing is written to disk. Each entry is the scrypt-derived key for one
// (passphrase, salt) pair.
const KEY_CACHE_MAX = 4096;
const KEY_CACHE_TTL_MS = 10 * 60 * 1000;
const keyCaches = new Map(); // passphrase -> Map(saltKey -> { key, at })

function passphraseCache(passphrase) {
  const k = String(passphrase);
  let m = keyCaches.get(k);
  if (!m) {
    m = new Map();
    keyCaches.set(k, m);
  }
  return m;
}

function remember(cache, saltKey, key) {
  // Re-insert so the Map's iteration order stays LRU (oldest first).
  cache.delete(saltKey);
  cache.set(saltKey, { key, at: Date.now() });
  while (cache.size > KEY_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

function lookup(cache, saltKey) {
  const hit = cache.get(saltKey);
  if (!hit) return null;
  if (Date.now() - hit.at > KEY_CACHE_TTL_MS) {
    cache.delete(saltKey);
    return null;
  }
  remember(cache, saltKey, hit.key);
  return hit.key;
}

function cachedOrDerive(passphrase, salt) {
  const cache = passphraseCache(passphrase);
  const saltKey = salt.toString("base64");
  const hit = lookup(cache, saltKey);
  if (hit) return hit;
  const key = crypto.scryptSync(String(passphrase), salt, 32, SCRYPT_PARAMS);
  remember(cache, saltKey, key);
  return key;
}

// Async derivation for request paths that may decrypt many values: it runs on
// the libuv thread pool, so one document's assets do not block the event loop
// for every other request in the same instance.
function deriveKeyV2Async(passphrase, salt) {
  const cache = passphraseCache(passphrase);
  const saltKey = salt.toString("base64");
  const hit = lookup(cache, saltKey);
  if (hit) return Promise.resolve(hit);
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(passphrase), salt, 32, SCRYPT_PARAMS, (err, key) => {
      if (err) return reject(err);
      remember(cache, saltKey, key);
      resolve(key);
    });
  });
}

export function encryptText(text, passphrase) {
  if (!text) return "";
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", deriveKeyV2(passphrase, salt), iv);
  const enc = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return [
    "v2",
    salt.toString("base64"),
    iv.toString("base64"),
    c.getAuthTag().toString("base64"),
    enc.toString("base64"),
  ].join(".");
}

export function isLegacyCiphertext(blob) {
  return typeof blob === "string" && blob.length > 0 && !blob.startsWith(V2_PREFIX);
}

function openGcm(key, ivB64, tagB64, ctB64) {
  const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  d.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([d.update(Buffer.from(ctB64, "base64")), d.final()]).toString("utf8");
}

export function decryptText(blob, passphrase) {
  if (!blob) return "";
  if (blob.startsWith(V2_PREFIX)) {
    const parts = blob.split(".");
    if (parts.length !== 5) throw new Error("Malformed v2 ciphertext");
    const [, saltB64, ivB64, tagB64, ctB64] = parts;
    const salt = Buffer.from(saltB64, "base64");
    const d = crypto.createDecipheriv(
      "aes-256-gcm",
      deriveKeyV2(passphrase, salt),
      Buffer.from(ivB64, "base64"),
    );
    d.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([d.update(Buffer.from(ctB64, "base64")), d.final()]).toString("utf8");
  }
  const [ivB64, tagB64, ctB64] = blob.split(".");
  const d = crypto.createDecipheriv(
    "aes-256-gcm",
    legacyKey(passphrase),
    Buffer.from(ivB64 || "", "base64"),
  );
  d.setAuthTag(Buffer.from(tagB64 || "", "base64"));
  return Buffer.concat([d.update(Buffer.from(ctB64 || "", "base64")), d.final()]).toString("utf8");
}

/**
 * Hand back a v2 blob for a value that is still stored as v1, so the row can be
 * rewritten in the current format. Returns "" when the value is already v2 (or
 * empty), meaning there is nothing to do. Never called with the v1 key: the
 * re-sealed value is produced by encryptText, i.e. a fresh scrypt derivation.
 */
export function sealLegacy(blob, plaintext, passphrase) {
  if (!isLegacyCiphertext(blob) || !plaintext) return "";
  return encryptText(plaintext, passphrase);
}

/**
 * Same contract as decryptText, but awaits the scrypt derivation instead of
 * blocking the event loop. Use this on request paths that may touch many
 * encrypted values in one response. Pre-v2 blobs need no derivation of their
 * own, so they are opened by decryptText directly.
 */
export async function decryptTextAsync(blob, passphrase) {
  if (!blob) return "";
  if (blob.startsWith(V2_PREFIX)) {
    const parts = blob.split(".");
    if (parts.length !== 5) throw new Error("Malformed v2 ciphertext");
    const [, saltB64, ivB64, tagB64, ctB64] = parts;
    const key = await deriveKeyV2Async(passphrase, Buffer.from(saltB64, "base64"));
    return openGcm(key, ivB64, tagB64, ctB64);
  }
  return decryptText(blob, passphrase);
}

export function hmacSha256Hex(secret, message) {
  return crypto.createHmac("sha256", String(secret)).update(String(message)).digest("hex");
}

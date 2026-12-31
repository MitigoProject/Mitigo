import crypto from 'node:crypto'

// scrypt is deliberately expensive (N=32768 ~ 90-100 ms of a single CPU core).
// It is a *key derivation* cost, not a per-value cost: the key for a given
// (passphrase, salt) is fixed, so the same value is derived again on every
// page load. Deriving it once and caching it turns /api/state from seconds
// (one derive per asset credential note) into milliseconds.
const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const V2_PREFIX = 'v2.'
// A derived key is stable for the life of the process, so the cache is bounded
// by *time* as well as by count: a workspace with more encrypted assets than
// KEY_CACHE_MAX still pays the derivation cost once per TTL window instead of
// once per request. Both bounds are generous because the entries are 32-byte
// strings (no secret is ever stored - only sha256(passphrase)+salt).
const KEY_CACHE_MAX = 4096
const KEY_CACHE_TTL_MS = 10 * 60 * 1000

export function passphraseStrength(passphrase) {
  const p = String(passphrase || '')
  const distinct = new Set(p).size
  return {
    length: p.length,
    distinct,
    ok: p.length >= 32,
    strong: p.length >= 48 && distinct >= 10,
  }
}

// Cache keyed on the derived input, not the secret: an HMAC of the passphrase
// plus the salt, so the cache never holds the passphrase itself. The HMAC key
// is random per process and never persisted, so this lookup digest is useless
// outside this process and cannot be precomputed or reused as a password hash.
const keyCache = new Map() // cacheKey -> { key, at }
const CACHE_PEPPER = crypto.randomBytes(32)
const keyCacheKey = (passphrase, salt) =>
  crypto.createHmac('sha256', CACHE_PEPPER).update(String(passphrase)).digest('base64') + ':' + salt.toString('base64')

function remember(cacheKey, key) {
  // Re-insert so the Map's iteration order stays LRU (oldest first).
  keyCache.delete(cacheKey)
  keyCache.set(cacheKey, { key, at: Date.now() })
  while (keyCache.size > KEY_CACHE_MAX) {
    const oldest = keyCache.keys().next().value
    keyCache.delete(oldest)
  }
}

function lookup(cacheKey) {
  const hit = keyCache.get(cacheKey)
  if (!hit) return null
  if (Date.now() - hit.at > KEY_CACHE_TTL_MS) { keyCache.delete(cacheKey); return null }
  remember(cacheKey, hit.key)
  return hit.key
}

function deriveKeyV2(passphrase, salt) {
  const k = keyCacheKey(passphrase, salt)
  const hit = lookup(k)
  if (hit) return hit
  const key = crypto.scryptSync(String(passphrase), salt, 32, SCRYPT_PARAMS)
  remember(k, key)
  return key
}

// Async derivation for request paths that may decrypt many values: it runs on
// the libuv thread pool, so one document's assets do not block the event loop
// for every other request in the same instance.
function deriveKeyV2Async(passphrase, salt) {
  const k = keyCacheKey(passphrase, salt)
  const hit = lookup(k)
  if (hit) return Promise.resolve(hit)
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(passphrase), salt, 32, SCRYPT_PARAMS, (err, key) => {
      if (err) return reject(err)
      remember(k, key)
      resolve(key)
    })
  })
}

function legacyKey(passphrase) {
  return crypto.createHash('sha256').update(String(passphrase)).digest()
}

export function encryptText(text, passphrase) {
  if (!text) return ''
  const salt = crypto.randomBytes(16)
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', deriveKeyV2(passphrase, salt), iv)
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()])
  return [
    'v2',
    salt.toString('base64'),
    iv.toString('base64'),
    c.getAuthTag().toString('base64'),
    enc.toString('base64'),
  ].join('.')
}

export function isLegacyCiphertext(blob) {
  return typeof blob === 'string' && blob.length > 0 && !blob.startsWith(V2_PREFIX)
}

function openGcm(key, ivB64, tagB64, ctB64) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'))
  d.setAuthTag(Buffer.from(tagB64, 'base64'))
  return Buffer.concat([d.update(Buffer.from(ctB64, 'base64')), d.final()]).toString('utf8')
}

export function decryptText(blob, passphrase) {
  if (!blob) return ''
  if (blob.startsWith(V2_PREFIX)) {
    const parts = blob.split('.')
    if (parts.length !== 5) throw new Error('Malformed v2 ciphertext')
    const [, saltB64, ivB64, tagB64, ctB64] = parts
    return openGcm(deriveKeyV2(passphrase, Buffer.from(saltB64, 'base64')), ivB64, tagB64, ctB64)
  }
  const [ivB64, tagB64, ctB64] = blob.split('.')
  return openGcm(legacyKey(passphrase), ivB64 || '', tagB64 || '', ctB64 || '')
}

/**
 * Same contract as decryptText, but awaits the scrypt derivation instead of
 * blocking the event loop. Use this on request paths that may touch many
 * encrypted values in one response.
 */
export async function decryptTextAsync(blob, passphrase) {
  if (!blob) return ''
  if (blob.startsWith(V2_PREFIX)) {
    const parts = blob.split('.')
    if (parts.length !== 5) throw new Error('Malformed v2 ciphertext')
    const [, saltB64, ivB64, tagB64, ctB64] = parts
    const key = await deriveKeyV2Async(passphrase, Buffer.from(saltB64, 'base64'))
    return openGcm(key, ivB64, tagB64, ctB64)
  }
  const [ivB64, tagB64, ctB64] = blob.split('.')
  return openGcm(legacyKey(passphrase), ivB64 || '', tagB64 || '', ctB64 || '')
}

export function hmacSha256Hex(secret, message) {
  return crypto.createHmac('sha256', String(secret)).update(String(message)).digest('hex')
}

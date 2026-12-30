import crypto from 'node:crypto'

const SCRYPT_PARAMS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const V2_PREFIX = 'v2.'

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

function deriveKeyV2(passphrase, salt) {
  return crypto.scryptSync(String(passphrase), salt, 32, SCRYPT_PARAMS)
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

export function decryptText(blob, passphrase) {
  if (!blob) return ''
  if (blob.startsWith(V2_PREFIX)) {
    const parts = blob.split('.')
    if (parts.length !== 5) throw new Error('Malformed v2 ciphertext')
    const [, saltB64, ivB64, tagB64, ctB64] = parts
    const salt = Buffer.from(saltB64, 'base64')
    const d = crypto.createDecipheriv('aes-256-gcm', deriveKeyV2(passphrase, salt), Buffer.from(ivB64, 'base64'))
    d.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([d.update(Buffer.from(ctB64, 'base64')), d.final()]).toString('utf8')
  }
  const [ivB64, tagB64, ctB64] = blob.split('.')
  const d = crypto.createDecipheriv('aes-256-gcm', legacyKey(passphrase), Buffer.from(ivB64 || '', 'base64'))
  d.setAuthTag(Buffer.from(tagB64 || '', 'base64'))
  return Buffer.concat([d.update(Buffer.from(ctB64 || '', 'base64')), d.final()]).toString('utf8')
}

export function hmacSha256Hex(secret, message) {
  return crypto.createHmac('sha256', String(secret)).update(String(message)).digest('hex')
}

import { supabase } from '@/integrations/supabase/client'
import { getGuestSession, guestRequest, guestFileBlob } from './guest.js'

const authHeaders = async () => {
  try {
    const out = await Promise.race([supabase.auth.getSession(), new Promise(res => setTimeout(() => res(null), 3000))])
    return out?.data?.session ? { Authorization: `Bearer ${out.data.session.access_token}` } : {}
  } catch { return {} }
}
const send = async (method, url, body) => {
  if (getGuestSession()) return guestRequest(method, url, body || {})
  const headers = await authHeaders()
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const r = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  let out = null
  try { out = await r.json() } catch {}
  if (!r.ok) throw new Error(out?.error || `Request failed (${r.status})`)
  return out
}
export const api = {
  get: (u) => send('GET', u),
  post: (u, body) => send('POST', u, body || {}),
  patch: (u, body) => send('PATCH', u, body || {}),
  del: (u, body) => send('DELETE', u, body || {})
}
export const fetchFile = async (file) => {
  if (getGuestSession()) return guestFileBlob(file.id)
  const r = await fetch(`/api/files/${file.id}`, { headers: await authHeaders() })
  if (!r.ok) throw new Error(`Could not download ${file.name}`)
  return r.blob()
}
export const downloadFile = async (file) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await fetchFile(file))
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}
// Files above this size cannot travel through the API as base64 JSON: Vercel
// functions reject bodies over 4.5 MB, and base64 adds a third again. Anything
// bigger goes straight from the browser to Supabase Storage with a signed
// ticket, and the API only stores the metadata row.
export const DIRECT_UPLOAD_OVER = 2_000_000
const directUpload = async (refId, file) => {
  const ticket = await send('POST', `/api/reports/${refId}/files/ticket`, { name: file.name, size: file.size })
  const base = import.meta.env['VITE_SUPABASE_URL']
  if (!base || !ticket.token || !ticket.path) throw new Error('Attachment storage is not configured')
  // Supabase's signed upload URL takes the token as a query parameter and the
  // publishable key as the apikey header; no user session is sent along.
  const url = `${base}/storage/v1/object/upload/sign/attachments/${ticket.path}?token=${encodeURIComponent(ticket.token)}`
  const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY']
  const put = await fetch(url, {
    method: 'PUT',
    headers: { apikey: key, 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false' },
    body: file,
  })
  if (!put.ok) throw new Error('Upload failed - try again or use a smaller file')
  return send('POST', `/api/reports/${refId}/files/register`, { path: ticket.path, name: file.name, mime: file.type || 'application/octet-stream' })
}
export const uploadAttachment = async (refId, file) => {
  if (getGuestSession() || file.size <= DIRECT_UPLOAD_OVER) {
    const dataUrl = await fileToB64(file)
    return send('POST', `/api/reports/${refId}/files`, { name: file.name, mime: file.type || 'application/octet-stream', b64: dataUrl.split(',')[1] || '' })
  }
  return directUpload(refId, file)
}
export const fileToB64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = reject
  reader.readAsDataURL(file)
})

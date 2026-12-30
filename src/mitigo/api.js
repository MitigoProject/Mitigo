// Thin fetch wrapper for the Mitigo API. Sends the signed-in user's access token.
// Guest mode (localStorage workspace, see guest.js) is detected here so the
// entire app talks to the same api.* surface with no server involved.
import { supabase } from '@/integrations/supabase/client'
import { getGuestSession, guestRequest, guestFileBlob } from './guest.js'

const authHeaders = async () => {
  const { data } = await supabase.auth.getSession()
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {}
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
export const fileToB64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = reject
  reader.readAsDataURL(file)
})

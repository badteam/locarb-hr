import { supabase } from './supabase'

// The photo that goes with a phone punch. Same switch as PUSH_GATE in push.js:
// 'test' = only phones that opened the site once with ?selfie=1 · 'all' = everybody · 'off' = nobody.
export const SELFIE = 'test'
export function selfieActive() {
  if (SELFIE === 'all') return true
  if (SELFIE !== 'test') return false
  try {
    const q = new URLSearchParams(location.search).get('selfie')
    if (q === '1') localStorage.setItem('selfie', '1')
    if (q === '0') localStorage.removeItem('selfie')
    return localStorage.getItem('selfie') === '1'
  } catch { return false }
}

const MAX_SIDE = 480 // a face is clear at this size and the file stays around 30-50 KB
const toJpeg = (canvas) => new Promise((resolve) => {
  // step the quality down until it fits the bucket's 300 KB limit
  const go = (q) => canvas.toBlob((b) => (b && b.size > 290000 && q > 0.35 ? go(q - 0.15) : resolve(b)), 'image/jpeg', q)
  go(0.72)
})
// src: the running <video>, or a picture that came from the phone's camera app
export async function shrinkFrame(src) {
  const w = src.videoWidth || src.naturalWidth || src.width, h = src.videoHeight || src.naturalHeight || src.height
  if (!w || !h) return null
  const s = Math.min(1, MAX_SIDE / Math.max(w, h)), c = document.createElement('canvas')
  c.width = Math.round(w * s); c.height = Math.round(h * s)
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height)
  return toJpeg(c)
}
export async function shrinkFile(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url })
    return await shrinkFrame(img)
  } catch { return null } finally { URL.revokeObjectURL(url) }
}

const within = (p, ms) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error('timeout')), ms))])
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait' }).format(new Date())

// shot: { blob, how: 'live' | 'file' } or { how: 'none', reason }. The punch is already recorded, so nothing here may throw.
// Returns true when what was asked is stored; false = the photo could not be sent (the punch shows without a photo).
export async function saveSelfie(punchId, employeeId, kind, shot) {
  const note = (reason) => supabase.rpc('add_punch_selfie', { p_attendance: punchId, p_kind: kind, p_how: 'none', p_reason: reason }).then((r) => !r.error, () => false)
  if (!shot.blob) return note(shot.reason)
  for (let i = 0; i < 2; i++) {
    try {
      const path = `${employeeId}/${day()}/${crypto.randomUUID()}.jpg`
      const up = await within(supabase.storage.from('punch-selfies').upload(path, shot.blob, { contentType: 'image/jpeg' }), 15000)
      if (up.error) throw up.error
      const { error } = await within(supabase.rpc('add_punch_selfie', { p_attendance: punchId, p_kind: kind, p_path: path, p_how: shot.how }), 10000)
      if (error) throw error
      return true
    } catch { /* weak network: once more, then say so */ }
  }
  await within(note('upload'), 8000).catch(() => {})
  return false
}

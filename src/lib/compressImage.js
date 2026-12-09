// One shared photo shrinker for every upload in the app.
// kind 'photo' -> 1600px long side, JPEG 0.78 (dish / equipment / goods photos)
// kind 'doc'   -> 2200px long side, JPEG 0.85 (invoices, IDs, plates, labels the AI reads)
// Never blocks an upload: PDFs, small files, odd formats or any failure return the original file.
const PRESETS = {
  photo: { max: 1600, q: 0.78, skip: 300 * 1024 },
  doc: { max: 2200, q: 0.85, skip: 300 * 1024 },
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { /* try plain / Image() below */ }
    try { return await createImageBitmap(file) } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise((res, rej) => {
      const img = new Image()
      img.onload = () => res(img)
      img.onerror = rej
      img.src = url
    })
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}

export async function compressImage(file, kind = 'photo') {
  try {
    if (!file || !file.type || !file.type.startsWith('image/')) return file
    if (/gif|svg/i.test(file.type)) return file
    const p = PRESETS[kind] || PRESETS.photo
    if (file.size < p.skip) return file
    const src = await decode(file)
    const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height
    if (!w || !h) return file
    const scale = Math.min(1, p.max / Math.max(w, h))
    const c = document.createElement('canvas')
    c.width = Math.round(w * scale); c.height = Math.round(h * scale)
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height) // transparent PNGs -> white, not black
    ctx.drawImage(src, 0, 0, c.width, c.height)
    if (src.close) src.close()
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', p.q))
    if (!blob || blob.size >= file.size) return file
    const base = (file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo'
    return new File([blob], `${base}.jpg`, { type: 'image/jpeg', lastModified: Date.now() })
  } catch { return file }
}

if (typeof window !== 'undefined') window.compressImage = compressImage

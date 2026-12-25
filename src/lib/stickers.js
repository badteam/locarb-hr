// Equipment stickers as one real PDF: one page per device, at the exact paper size.
// The browser draws each sticker (so Arabic letters join properly) and pdf-lib puts them in one file.
// Used by the equipment page; the look was approved by Badr on 25 Dec 2026.
import { PDFDocument } from 'pdf-lib'
import QRCode from 'qrcode'
import f500 from '../assets/stickers/tajawal-500.woff2?url'
import f700 from '../assets/stickers/tajawal-700.woff2?url'
import f900 from '../assets/stickers/tajawal-900.woff2?url'
import logoUrl from '../assets/stickers/logo.png?url'

// first = the roll LoCarb uses for equipment (YAKUT 100X75, 500 labels; confirmed by Badr 26 Dec 2026).
// The other two were also bought in Oct - Nov 2026.
export const STICKER_SIZES = [
  { w: 100, h: 75, label: '10 × 7.5 سم' },
  { w: 100, h: 80, label: '10 × 8 سم' },
  { w: 50, h: 25, label: '5 × 2.5 سم' },
]
export const sizeOk = (w, h) => w >= 40 && w <= 210 && h >= 20 && h <= 297

const INK = '#16190F'
const DPI = 300
// built into a single page the font is already inside the address: hand its bytes over directly
const fontSource = (u) => (u.startsWith('data:') ? Uint8Array.from(atob(u.split(',')[1]), (x) => x.charCodeAt(0)) : `url(${u})`)
let assets = null
function loadAssets() {
  if (!assets) {
    assets = (async () => {
      const faces = await Promise.all([[f500, '500'], [f700, '700'], [f900, '900']].map(([u, weight]) => new FontFace('StickerFont', fontSource(u), { weight }).load()))
      faces.forEach((f) => document.fonts.add(f))
      const logo = new Image(); logo.src = logoUrl; await logo.decode()
      return logo
    })()
    assets.catch(() => { assets = null })
  }
  return assets
}

const tempText = (u) => (u.min_temp != null && u.max_temp != null ? `${u.min_temp} to ${u.max_temp}°C` : u.max_temp != null ? `${u.max_temp}°C or colder` : '')

function drawSticker(c, u, W, H, k, qr, logo) {
  const font = (mm, weight) => { c.font = `${weight} ${mm * k}px StickerFont, Tahoma, Arial, sans-serif` }
  const isAr = (s) => /[؀-ۿ]/.test(s)
  const lines = (s, mm, weight, width, max) => {
    font(mm, weight)
    const out = []; let line = ''
    for (const word of String(s).split(/\s+/)) {
      const t = line ? line + ' ' + word : word
      if (line && c.measureText(t).width > width * k) { out.push(line); line = word } else line = t
    }
    if (line) out.push(line)
    if (out.length <= max && out.every((l) => c.measureText(l).width <= width * k)) return out
    return null
  }
  const text = (s, x, y, align = 'left') => { c.direction = isAr(s) ? 'rtl' : 'ltr'; c.textAlign = align; c.fillText(s, x * k, y * k) }
  // text that must stay on one line gets smaller until it fits
  const one = (s, x, y, mm, weight, width, align) => { let m = mm; font(m, weight); while (m > 1.4 && c.measureText(s).width > width * k) { m -= 0.1; font(m, weight) } text(s, x, y, align); return m }
  const drawQr = (x, y, mm) => {
    const n = qr.size, px = Math.floor((mm * k) / n), off = Math.floor((mm * k - px * n) / 2)
    c.fillStyle = '#000'
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (qr.data[r * n + q]) c.fillRect(Math.round(x * k) + off + q * px, Math.round(y * k) + off + r * px, px, px)
    c.fillStyle = INK
  }
  c.fillStyle = '#fff'; c.fillRect(0, 0, W * k, H * k); c.fillStyle = INK; c.textBaseline = 'alphabetic'
  const en = u.name_en || (!isAr(u.name || '') && u.name) || u.kind_en, ar = isAr(u.name || '') ? u.name : u.kind_ar

  if (H < 45 || W < 75) { // small roll: the code, the name and the QR only
    const p = Math.min(2, H * 0.08), q = Math.min(H - 2 * p, W * 0.44), x = p + q + p, cw = W - p - x, s = Math.min(H / 25, W / 50)
    drawQr(p, (H - q) / 2, q)
    let y = p + 3.9 * s
    one(u.code, x, y, 4.8 * s, 900, cw)
    const e = [2.9, 2.6, 2.3, 2].map((m) => [m, lines(en, m * s, 700, cw, 2)]).find((v) => v[1]) || [1.8, [en]]
    font(e[0] * s, 700); y += 1
    e[1].forEach((l) => { y += e[0] * 1.15 * s; text(l, x, y) })
    one(ar, x, y + 3.4 * s, 2.7 * s, 700, cw)
    one('Not working? Scan me', x, H - p - 0.6 * s, 2.4 * s, 700, cw)
    return
  }

  const s = Math.min(W / 100, H / 75), p = 4 * s, ft = 17 * s, gap = 3 * s
  const area = H - 2 * p - ft - gap, q = Math.min(area, (W - 2 * p) * 0.47, 46 * s), x = p + q + 4 * s, cw = W - p - x, top = p
  drawQr(p, top, q)
  const lh = 12.5 * s, lw = (logo.width / logo.height) * lh
  c.drawImage(logo, (W - p - lw) * k, top * k, lw * k, lh * k)
  one(u.branch_en, x, top + 3 * s, 3.5 * s, 700, cw - lw - s)
  one(u.branch_ar, x, top + 7.6 * s, 3.7 * s, 700, cw - lw - s)
  const foot = [[u.brand, u.model].filter(Boolean).join(' '), u.sticker_note].filter(Boolean), t = tempText(u)
  const footH = foot.length * 3.8 * s + (t ? 5.4 * s : 0)
  let y = top + lh + 2.4 * s
  for (const z of [1, 0.92, 0.85, 0.78, 0.7]) {
    // a name too long even at the smallest size goes on one line that shrinks, never missing
    let e = lines(en, 5 * s * z, 700, cw, 2), a = lines(ar, 4 * s * z, 700, cw, 2)
    if ((!e || !a) && z > 0.7) continue
    if (!e || !a) { y += 4.6 * s; one(en, x, y, 4.4 * s, 700, cw); y += 5 * s; one(ar, x, y, 3.8 * s, 700, cw); break }
    if (z > 0.7 && y + (e.length * 5.5 + a.length * 5.1 + 1) * s * z + footH > top + area) continue
    font(5 * s * z, 700); e.forEach((l) => { y += 5.5 * s * z - (l === e[0] ? 1.4 * s * z : 0); text(l, x, y) })
    font(4 * s * z, 700); y += s; a.forEach((l) => { y += 5.1 * s * z; text(l, x, y) })
    break
  }
  y = top + area - footH
  foot.forEach((l) => { y += 3.8 * s; one(l, x, y - 0.8 * s, 2.9 * s, 500, cw) })
  if (t) one(t, x, y + 4.4 * s, 4.4 * s, 900, cw)
  const fy = H - p - ft
  c.beginPath(); c.roundRect(p * k, fy * k, (W - 2 * p) * k, ft * k, 3 * s * k); c.fill()
  c.fillStyle = '#fff'
  one(u.code, p + 4.5 * s, fy + 11.1 * s, 7.4 * s, 900, (W - 2 * p) * 0.48)
  one('Not working? Scan me', W - p - 4.5 * s, fy + 7.4 * s, 3.9 * s, 700, (W - 2 * p) * 0.44, 'right')
  one('خربان؟ امسح الكود', W - p - 4.5 * s, fy + 12.7 * s, 3.9 * s, 700, (W - 2 * p) * 0.44, 'right')
}

// units: { code, name, name_en, kind_ar, kind_en, brand, model, sticker_note, min_temp, max_temp, branch_ar, branch_en }
export async function stickersPdf(units, { w, h, base, onProgress } = {}) {
  const logo = await loadAssets()
  const k = DPI / 25.4, cv = document.createElement('canvas')
  cv.width = Math.round(w * k); cv.height = Math.round(h * k)
  const c = cv.getContext('2d'), pdf = await PDFDocument.create()
  pdf.setTitle('LoCarb equipment stickers')
  const pw = (w / 25.4) * 72, ph = (h / 25.4) * 72
  for (let i = 0; i < units.length; i++) {
    drawSticker(c, units[i], w, h, k, QRCode.create(base + units[i].code, { errorCorrectionLevel: 'Q' }).modules, logo)
    const blob = await new Promise((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('sticker image'))), 'image/png'))
    pdf.addPage([pw, ph]).drawImage(await pdf.embedPng(await blob.arrayBuffer()), { x: 0, y: 0, width: pw, height: ph })
    onProgress?.(i + 1, units.length)
  }
  return new Blob([await pdf.save()], { type: 'application/pdf' })
}

// small preview of one sticker, for the size picker
export async function stickerPreview(canvas, unit, { w, h, base }) {
  const logo = await loadAssets(), k = 6
  canvas.width = Math.round(w * k); canvas.height = Math.round(h * k)
  drawSticker(canvas.getContext('2d'), unit, w, h, k, QRCode.create(base + unit.code, { errorCorrectionLevel: 'Q' }).modules, logo)
}

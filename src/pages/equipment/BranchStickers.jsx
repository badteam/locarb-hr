import { useEffect, useMemo, useRef, useState } from 'react'
import { STICKER_SIZES, sizeOk, stickersPdf, stickerPreview } from '../../lib/stickers.js'
import Icon from '../../components/Icon.jsx'

// One press prints every sticker of one branch (Badr, 25 Dec 2026: «بس يضغط طباعة، ستيكرات الفرع كلهم ينطبعون»).
// Each person sees only the branches the database lets them see: a branch manager gets one, owners and HR get all.
const KEY = 'equip-sticker-size'
export const savedSize = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && sizeOk(v.w, v.h) ? v : null } catch { return null } }

// phones open the PDF in a new tab (share / print from there); computers get the print window straight away
export async function openPdf(blob, name, mode, tab) {
  const url = URL.createObjectURL(blob)
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000)
  if (mode === 'pdf') { const a = document.createElement('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove(); return }
  if (tab) { tab.location.href = url; return }
  document.getElementById('sticker-print')?.remove()
  const f = document.createElement('iframe')
  f.id = 'sticker-print'; f.style.cssText = 'position:fixed;width:1px;height:1px;border:0;opacity:0;bottom:0;left:0'
  f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print() } catch { window.open(url, '_blank') } }
  f.src = url; document.body.append(f)
}

export default function BranchStickers({ units, branches, base, toUnit, output = openPdf, printLabel = 'اطبع الكل' }) {
  const [size, setSize] = useState(() => savedSize() || { w: STICKER_SIZES[0].w, h: STICKER_SIZES[0].h })
  const [custom, setCustom] = useState(() => !STICKER_SIZES.some((x) => x.w === size.w && x.h === size.h))
  const [cw, setCw] = useState(String(size.w)), [ch, setCh] = useState(String(size.h))
  const [busy, setBusy] = useState(null)   // { id, mode, n, of }
  const [err, setErr] = useState('')
  const cv = useRef(null)
  const rows = useMemo(() => Object.values(branches).map((b) => ({ b, list: (units || []).filter((u) => u.branch_id === b.id && u.has_sticker !== false && u.status !== 'retired') })).filter((r) => r.list.length), [units, branches])
  const first = rows[0]?.list[0]

  const pick = (w, h) => { setSize({ w, h }); setErr(''); try { localStorage.setItem(KEY, JSON.stringify({ w, h })) } catch { /* private mode */ } }
  const typed = (w, h) => { setCw(w); setCh(h); if (sizeOk(Number(w), Number(h))) pick(Number(w), Number(h)) }
  useEffect(() => { if (first && cv.current) stickerPreview(cv.current, toUnit(first), { ...size, base }).catch(() => {}) }, [first, size, base, toUnit])
  if (!rows.length) return null
  const bad = custom && !sizeOk(Number(cw), Number(ch))

  const go = async (r, mode, one) => {
    const list = one ? r.list.slice(0, 1) : r.list
    const touch = window.matchMedia?.('(pointer: coarse)').matches
    const tab = output === openPdf && mode === 'print' && touch ? window.open('', '_blank') : null   // must open inside the press
    setErr(''); setBusy({ id: one ? 'one' : r.b.id, mode, n: 0, of: list.length })
    try {
      const blob = await stickersPdf(list.map(toUnit), { ...size, base, onProgress: (n, of) => setBusy({ id: one ? 'one' : r.b.id, mode, n, of }) })
      await output(blob, `LoCarb ${one ? 'test sticker' : 'stickers'} ${r.b.name_en || r.b.name} ${size.w}x${size.h}mm.pdf`, mode, tab)
    } catch { tab?.close(); setErr('ما طلع الملف. جرّب مرة ثانية.') }
    setBusy(null)
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2 style={{ fontSize: 18, marginBottom: 12 }}>اطبع ستيكرات الفرع</h2>
      <div className="row" style={{ gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 300px', minWidth: 0 }}>
          {rows.map((r) => {
            const on = busy?.id === r.b.id
            return (
              <div key={r.b.id} className="row" style={{ gap: 8, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                <div className="grow"><b>{r.b.name}</b><div className="sub">{on ? `${busy.n} من ${busy.of}` : `${r.list.length} ستيكر`}</div></div>
                <button className="btn primary" disabled={!!busy || bad} onClick={() => go(r, 'print')}>{on && busy.mode === 'print' ? <span className="spinner" /> : <Icon name="print" size={16} />} {printLabel}</button>
                {output === openPdf && <button className="btn" disabled={!!busy || bad} onClick={() => go(r, 'pdf')} aria-label={`نزّل PDF ${r.b.name}`}>PDF</button>}
              </div>)
          })}
          {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}
        </div>
        <div style={{ flex: '0 1 300px', minWidth: 0 }}>
          <div className="sub" style={{ marginBottom: 6 }}>مقاس الستيكر</div>
          <div className="chips">
            {STICKER_SIZES.map((x) => <button key={x.label} type="button" className={'chip' + (!custom && size.w === x.w && size.h === x.h ? ' on' : '')} onClick={() => { setCustom(false); setCw(String(x.w)); setCh(String(x.h)); pick(x.w, x.h) }}>{x.label}</button>)}
            <button type="button" className={'chip' + (custom ? ' on' : '')} onClick={() => setCustom(true)}>مقاس ثاني</button>
          </div>
          {custom && <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <label className="sub">العرض (ملم)<input id="stw" className="input ltr" inputMode="numeric" value={cw} onChange={(e) => typed(e.target.value.replace(/\D/g, ''), ch)} /></label>
            <label className="sub">الارتفاع (ملم)<input id="sth" className="input ltr" inputMode="numeric" value={ch} onChange={(e) => typed(cw, e.target.value.replace(/\D/g, ''))} /></label></div>}
          {bad && <div className="sub" style={{ marginTop: 6, color: 'var(--red)' }}>العرض من 40 إلى 210، والارتفاع من 20 إلى 297 ملم</div>}
          <canvas ref={cv} style={{ display: 'block', width: '100%', maxWidth: size.w >= 75 ? 280 : 190, height: 'auto', marginTop: 12, border: '1px solid var(--line)', borderRadius: 8 }} />
          <button className="btn" style={{ marginTop: 10 }} disabled={!!busy || bad} onClick={() => go(rows[0], 'print', true)}>{busy?.id === 'one' ? <span className="spinner" /> : <Icon name="print" size={16} />} جرّب ستيكر واحد</button>
          <div className="sub" style={{ marginTop: 8 }}>عند الطباعة اختار نفس المقاس، والتكبير 100%.</div>
        </div>
      </div>
    </div>
  )
}

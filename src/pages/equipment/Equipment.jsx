import { useEffect, useState, useCallback, useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import QRCode from 'qrcode'
import { supabase, errMsg, fmtDate, fmtTime } from '../../lib/supabase'
import { useAccess } from '../../lib/access.jsx'
import { useLang } from '../../lib/i18n.jsx'
import { compressImage, ext } from '../../lib/docs'
import Icon from '../../components/Icon.jsx'

// سجل المعدات والأعطال: every unit per branch & station, its sticker (QR), and breakdown reports from staff.
// Reports raise alerts in the database (push + Telegram + WhatsApp to the technician) — see migrations 20261202_equipment_*.

const KINDS = {
  fridge: { ar: 'ثلاجة', en: 'Fridge', icon: '❄️' }, freezer: { ar: 'فريزر', en: 'Freezer', icon: '🧊' },
  chiller: { ar: 'تشيلر أرضي', en: 'Under-counter chiller', icon: '🧊' }, grill: { ar: 'جريل', en: 'Grill', icon: '🔥' },
  charcoal: { ar: 'شوّاية فحم', en: 'Charcoal grill', icon: '♨️' }, oven: { ar: 'فرن حراري بالهواء', en: 'Convection oven', icon: '🔆' },
  micro: { ar: 'مايكرويف', en: 'Microwave', icon: '📡' }, other: { ar: 'جهاز ثاني', en: 'Equipment', icon: '🔧' },
}
const STATIONS = { grill: 'ستيشن الجريل', cold: 'الستيشن البارد', hot: 'الطبخ الحار', prep: 'التحضير', barista: 'الباريستا', cashier: 'الكاشير', storage: 'المخزن', other: 'ثاني' }
const STATUS = { ok: ['شغال', 'ok'], issue: ['فيه مشكلة', 'amber'], broken: ['خربان', 'red'], repair: ['في الصيانة', 'blue'], retired: ['مستبعد', 'gray'] }
const RSTATUS = { open: ['مفتوح', 'red'], repair: ['في الصيانة', 'blue'], fixed: ['تصلّح', 'ok'], closed: ['مقفول', 'gray'] }
const RKIND = { broken: 'خربان / واقف', issue: 'شغال بس فيه مشكلة', missing: 'ناقصه شي' }
const money = (n) => (n == null ? '' : Number(n).toFixed(3))
const kindName = (k) => KINDS[k]?.ar || k
const temp = (u) => (u.min_temp != null && u.max_temp != null ? `${u.min_temp} – ${u.max_temp}°C` : u.max_temp != null ? `${u.max_temp}°C أو أبرد` : '')

// staff-facing words (the QR page) in the employee's language
const W = {
  'وش المشكلة؟': { en: "What's the problem?", hi: 'क्या समस्या है?', ne: 'के समस्या छ?' },
  'خربان / واقف': { en: 'Broken / stopped', hi: 'खराब / बंद', ne: 'बिग्रियो / बन्द' },
  'شغال بس فيه مشكلة': { en: 'Working but has a problem', hi: 'चल रहा है पर समस्या है', ne: 'चलिरहेको छ तर समस्या छ' },
  'ناقصه شي': { en: 'Something is missing', hi: 'कुछ कमी है', ne: 'केही नपुगेको छ' },
  'صوّر المشكلة': { en: 'Take a photo of the problem', hi: 'समस्या की फोटो लें', ne: 'समस्याको फोटो खिच्नुहोस्' },
  'اكتب وش صاير (بأي لغة)': { en: 'Write what happened (any language)', hi: 'लिखें क्या हुआ (किसी भी भाषा में)', ne: 'के भयो लेख्नुहोस् (जुनसुकै भाषामा)' },
  'أرسل البلاغ': { en: 'Send report', hi: 'रिपोर्ट भेजें', ne: 'रिपोर्ट पठाउनुहोस्' },
  'وصل البلاغ للإدارة ✓': { en: 'Report sent to management ✓', hi: 'रिपोर्ट मैनेजमेंट को पहुँच गई ✓', ne: 'रिपोर्ट व्यवस्थापनमा पुग्यो ✓' },
  'انقل الأكل اللي جوا لثلاجة ثانية الحين': { en: 'Move the food inside to another fridge now', hi: 'अंदर का खाना अभी दूसरे फ्रिज में रखें', ne: 'भित्रको खाना अहिल्यै अर्को फ्रिजमा सार्नुहोस्' },
  'نقلت الأكل': { en: 'I moved the food', hi: 'मैंने खाना हटा दिया', ne: 'मैले खाना सारें' },
  'شكراً': { en: 'Thank you', hi: 'धन्यवाद', ne: 'धन्यवाद' },
  'بلاغ مفتوح': { en: 'Open report', hi: 'खुली रिपोर्ट', ne: 'खुला रिपोर्ट' },
  'الحرارة المسموحة': { en: 'Allowed temperature', hi: 'सही तापमान', ne: 'ठीक तापक्रम' },
  'الجهاز مو موجود أو ما عندك صلاحية': { en: 'Not found, or you have no access', hi: 'नहीं मिला या अनुमति नहीं', ne: 'भेटिएन वा अनुमति छैन' },
  'بلّغ عن مشكلة': { en: 'Report a problem', hi: 'समस्या बताएँ', ne: 'समस्या रिपोर्ट गर्नुहोस्' },
  'اختار نوع المشكلة': { en: 'Choose the problem', hi: 'समस्या चुनें', ne: 'समस्या छान्नुहोस्' },
}
function useW() {
  const { lang } = useLang()
  return useCallback((s) => (lang === 'ar' ? s : W[s]?.[lang] || W[s]?.en || s), [lang])
}

async function uploadPhoto(branchId, file, folder) {
  const f = await compressImage(file)
  const path = `${branchId}/${folder}/${crypto.randomUUID()}.${ext(f)}`
  const { error } = await supabase.storage.from('equipment').upload(path, f, { contentType: f.type || 'image/jpeg' })
  if (error) throw error
  return path
}
function useSigned(paths) {
  const [urls, setUrls] = useState({})
  const key = (paths || []).filter(Boolean).join('|')
  useEffect(() => {
    const list = key ? key.split('|') : []
    if (!list.length) return
    supabase.storage.from('equipment').createSignedUrls(list, 3600).then(({ data }) => {
      const m = {}; (data || []).forEach((d, i) => { if (d.signedUrl) m[list[i]] = d.signedUrl }); setUrls(m)
    })
  }, [key])
  return urls
}

// ---------- stickers: 10 × 7.5 cm, same printer as the subscription box stickers ----------
async function printStickers(units, branches) {
  const base = window.location.origin + import.meta.env.BASE_URL + 'equipment/u/'
  const qrs = await Promise.all(units.map((u) => QRCode.toDataURL(base + u.code, { margin: 0, width: 360, errorCorrectionLevel: 'M' })))
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const body = units.map((u, i) => {
    const b = branches[u.branch_id] || {}
    return `<div class="st"><div class="q"><img src="${qrs[i]}"><div class="scan">امسح للتبليغ · Scan to report<br>रिपोर्ट गर्न स्क्यान</div></div>
      <div class="t"><div class="brand">LoCarb</div><div class="code">${esc(u.code)}</div>
      <div class="k">${KINDS[u.kind]?.icon || ''} ${esc(kindName(u.kind))}</div><div class="en">${esc(KINDS[u.kind]?.en || '')}</div>
      <div class="b">${esc(b.name || '')}${b.name_en ? ' · ' + esc(b.name_en) : ''}</div>
      ${temp(u) ? `<div class="tp">${esc(temp(u))}</div>` : ''}${u.name ? `<div class="n">${esc(u.name)}</div>` : ''}</div></div>`
  }).join('')
  const w = window.open('', '_blank')
  if (!w) { alert('اسمح بفتح النوافذ المنبثقة للطباعة'); return }
  w.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>ستيكرات المعدات</title><style>
    @page{size:100mm 75mm;margin:0}*{box-sizing:border-box;margin:0}body{font-family:Tahoma,Arial,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .st{width:100mm;height:75mm;padding:4mm;display:flex;gap:4mm;align-items:center;page-break-after:always;overflow:hidden;border:0}
    .q{width:44mm;text-align:center;flex:none}.q img{width:44mm;height:44mm;display:block}.scan{font-size:8.5px;margin-top:1.5mm;line-height:1.3}
    .t{flex:1;min-width:0}.brand{font-size:11px;font-weight:700;letter-spacing:.5px}.code{font-size:27px;font-weight:900;font-family:Arial;direction:ltr;text-align:right;line-height:1.1;margin:1mm 0}
    .k{font-size:17px;font-weight:700}.en{font-size:12px;direction:ltr;text-align:right}.b{font-size:12px;margin-top:1.5mm}
    .tp{font-size:22px;font-weight:900;direction:ltr;text-align:right;margin-top:1.5mm;border:.6mm solid #000;border-radius:2mm;padding:.5mm 2mm;display:inline-block}.n{font-size:11px;margin-top:1mm}
    @media screen{body{background:#ddd}.st{background:#fff;margin:4mm auto;box-shadow:0 1px 4px #0003}}
  </style></head><body>${body}<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`)
  w.document.close()
}

// ---------- add / edit a unit ----------
function UnitSheet({ unit, branches, onClose, onSaved }) {
  const blank = { branch_id: '', kind: 'fridge', name: '', station: '', location_note: '', brand: '', model: '', serial_no: '', purchase_date: '', purchase_cost: '',
    warranty_until: '', tech_name: '', tech_phone: '', min_temp: '', max_temp: '', status: 'ok', notes: '', photo_path: null, plate_path: null }
  const [f, setF] = useState(() => { const o = { ...blank }; for (const k in blank) if (unit && unit[k] != null) o[k] = unit[k]; return o })
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [info, setInfo] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const signed = useSigned([f.photo_path, f.plate_path])

  const pick = async (which, file) => {
    if (!file) return
    if (!f.branch_id) { setErr('اختار الفرع أول'); return }
    setErr(''); setInfo(''); setBusy(which)
    try {
      const path = await uploadPhoto(f.branch_id, file, 'units')
      const next = { ...f, [which]: path }
      setF(next)
      if (which === 'plate_path') {
        setBusy('read')
        const { data, error } = await supabase.functions.invoke('equipment-ai', { body: { action: 'plate', path } })
        if (error || !data?.ok) setInfo('ما قدر يقرا اللوحة. عبّي الماركة والسيريال يدوي.')
        else {
          const d = data.data || {}
          setF((x) => ({ ...x, brand: x.brand || d.brand || '', model: x.model || d.model || '', serial_no: x.serial_no || d.serial_no || '',
            kind: unit ? x.kind : (d.kind && KINDS[d.kind] ? d.kind : x.kind) }))
          setInfo('قرا لوحة الجهاز وعبّى البيانات. تأكد منها.')
        }
      }
    } catch (e) { setErr(errMsg(e)) }
    setBusy('')
  }

  const save = async (e) => {
    e.preventDefault(); setErr(''); setBusy('save')
    const num = (v) => (v === '' || v == null ? null : Number(v))
    const row = { branch_id: f.branch_id, kind: f.kind, name: f.name || null, station: f.station || null, location_note: f.location_note || null,
      brand: f.brand || null, model: f.model || null, serial_no: f.serial_no || null, purchase_date: f.purchase_date || null, purchase_cost: num(f.purchase_cost),
      warranty_until: f.warranty_until || null, tech_name: f.tech_name || null, tech_phone: (f.tech_phone || '').replace(/\D/g, '') || null,
      min_temp: num(f.min_temp), max_temp: num(f.max_temp), notes: f.notes || null, photo_path: f.photo_path || null, plate_path: f.plate_path || null }
    if (unit) row.status = f.status
    if (unit && unit.status !== 'retired' && f.status === 'retired') row.active = false
    if (unit && f.status !== 'retired') row.active = true
    const q = unit ? supabase.from('equipment').update(row).eq('id', unit.id) : supabase.from('equipment').insert(row)
    const { error } = await q
    setBusy('')
    if (error) setErr(errMsg(error)); else { onSaved(); onClose() }
  }
  const cold = ['fridge', 'freezer', 'chiller'].includes(f.kind)
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="sheet form" onSubmit={save} style={{ maxWidth: 640 }}>
        <div className="sheet-head"><div><h2 style={{ fontSize: 20 }}>{unit ? `تعديل ${unit.code}` : 'جهاز جديد'}</h2>
          {!unit && <div className="sub">الرقم (مثل JAB-FR-03) يطلع بروحه بعد الحفظ</div>}</div>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="field"><label htmlFor="eb">الفرع</label>
            <select id="eb" className="input" value={f.branch_id} onChange={set('branch_id')} required disabled={!!unit}>
              <option value="">اختار…</option>{Object.values(branches).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
          <div className="field"><label htmlFor="ek">النوع</label>
            <select id="ek" className="input" value={f.kind} onChange={set('kind')} disabled={!!unit}>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.ar}</option>)}</select></div>
          <div className="field"><label htmlFor="es">الستيشن</label>
            <select id="es" className="input" value={f.station} onChange={set('station')}>
              <option value="">—</option>{Object.entries(STATIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="field"><label htmlFor="en">اسم مميز (اختياري)</label><input id="en" className="input" value={f.name} onChange={set('name')} placeholder="مثل: ثلاجة الصوصات" /></div>
        </div>
        <div className="field"><label htmlFor="el">مكانه في الفرع</label><input id="el" className="input" value={f.location_note} onChange={set('location_note')} placeholder="مثل: جنب الجريل يمين" /></div>

        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <label className="upload" style={{ height: 110 }}>
            <input type="file" accept="image/*" capture="environment" onChange={(e) => { pick('photo_path', e.target.files[0]); e.target.value = '' }} />
            {busy === 'photo_path' ? <span className="spinner" /> : signed[f.photo_path] ? <img src={signed[f.photo_path]} alt="" style={{ maxHeight: 96, maxWidth: '100%' }} /> : <><Icon name="camera" /> صورة الجهاز</>}
          </label>
          <label className="upload" style={{ height: 110 }}>
            <input type="file" accept="image/*" capture="environment" onChange={(e) => { pick('plate_path', e.target.files[0]); e.target.value = '' }} />
            {busy === 'plate_path' || busy === 'read' ? <><span className="spinner" /> {busy === 'read' ? 'يقرا اللوحة…' : ''}</> : signed[f.plate_path] ? <img src={signed[f.plate_path]} alt="" style={{ maxHeight: 96, maxWidth: '100%' }} /> : <><Icon name="camera" /> صوّر لوحة السيريال، والنظام يقراها</>}
          </label>
        </div>
        {info && <div className="notice">{info}</div>}
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
          <div className="field"><label htmlFor="ebr">الماركة</label><input id="ebr" className="input" value={f.brand} onChange={set('brand')} /></div>
          <div className="field"><label htmlFor="emo">الموديل</label><input id="emo" className="input ltr" value={f.model} onChange={set('model')} /></div>
          <div className="field"><label htmlFor="esn">الرقم التسلسلي</label><input id="esn" className="input ltr" value={f.serial_no} onChange={set('serial_no')} /></div>
          <div className="field"><label htmlFor="epd">تاريخ الشراء</label><input id="epd" type="date" className="input" value={f.purchase_date} onChange={set('purchase_date')} /></div>
          <div className="field"><label htmlFor="epc">السعر (د.ك)</label><input id="epc" type="number" step="0.001" min="0" className="input" value={f.purchase_cost} onChange={set('purchase_cost')} /></div>
          <div className="field"><label htmlFor="ewu">الضمان لين</label><input id="ewu" type="date" className="input" value={f.warranty_until} onChange={set('warranty_until')} /></div>
        </div>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="field"><label htmlFor="etn">الفني / شركة الصيانة</label><input id="etn" className="input" value={f.tech_name} onChange={set('tech_name')} /></div>
          <div className="field"><label htmlFor="etp">رقم الفني (واتساب)</label><input id="etp" className="input ltr" inputMode="tel" value={f.tech_phone} onChange={set('tech_phone')} placeholder="9xxxxxxx" /></div>
        </div>
        {cold && <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="field"><label htmlFor="emn">أقل حرارة °C</label><input id="emn" type="number" step="0.5" className="input" value={f.min_temp} onChange={set('min_temp')} placeholder={f.kind === 'freezer' ? '' : '0'} /></div>
          <div className="field"><label htmlFor="emx">أعلى حرارة °C</label><input id="emx" type="number" step="0.5" className="input" value={f.max_temp} onChange={set('max_temp')} placeholder={f.kind === 'freezer' ? '-18' : '5'} /></div>
        </div>}
        {unit && <div className="field"><label htmlFor="est">الحالة</label>
          <select id="est" className="input" value={f.status} onChange={set('status')}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
          <div className="sub">"مستبعد" = الجهاز انشال أو تالف نهائياً (يختفي من القائمة ويبقى سجله).</div></div>}
        <div className="field"><label htmlFor="eno">ملاحظات</label><input id="eno" className="input" value={f.notes} onChange={set('notes')} /></div>
        {err && <div className="error">{err}</div>}
        <button className="btn primary block" disabled={!!busy}>{busy === 'save' ? <span className="spinner" /> : null} حفظ</button>
      </form>
    </div>
  )
}

function useBranches() {
  const [branches, setBranches] = useState({})
  useEffect(() => { supabase.from('branches').select('id,name,name_en').eq('active', true).order('name').then(({ data }) => setBranches(Object.fromEntries((data || []).map((b) => [b.id, b])))) }, [])
  return branches
}

function Tabs({ on }) {
  return (
    <div className="chips" style={{ marginBottom: 14 }}>
      <Link to="/equipment" className={'chip' + (on === 'units' ? ' on' : '')} style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>الأجهزة</Link>
      <Link to="/equipment/reports" className={'chip' + (on === 'reports' ? ' on' : '')} style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>البلاغات</Link>
    </div>
  )
}

// ---------- the register ----------
export default function Equipment() {
  const { can } = useAccess()
  const manage = can('manage_equipment')
  const branches = useBranches()
  const [units, setUnits] = useState(null)
  const [open, setOpen] = useState([])
  const [branch, setBranch] = useState('')
  const [kind, setKind] = useState('')
  const [st, setSt] = useState('')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState([])
  const [edit, setEdit] = useState(undefined)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    supabase.from('equipment').select('*').eq('active', true).order('code').then(({ data }) => setUnits(data || []))
    supabase.from('equipment_reports').select('id,equipment_id,urgent').in('status', ['open', 'repair']).then(({ data }) => setOpen(data || []))
  }, [])
  useEffect(() => { load() }, [load])

  const list = useMemo(() => (units || []).filter((u) => (!branch || u.branch_id === branch) && (!kind || u.kind === kind) && (!st || u.status === st)
    && (!q || [u.code, u.name, u.brand, u.model, u.serial_no, u.location_note, u.tech_name].join(' ').toLowerCase().includes(q.toLowerCase()))), [units, branch, kind, st, q])
  const c = (s) => (units || []).filter((u) => (!branch || u.branch_id === branch) && u.status === s).length
  const chosen = (units || []).filter((u) => sel.includes(u.id))
  const toggle = (id) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  const print = async (us) => { setBusy(true); try { await printStickers(us, branches) } finally { setBusy(false) } }

  return (
    <div>
      <div className="page-head">
        <div><h1>المعدات والأعطال</h1><div className="sub">كل جهاز في كل فرع، الستيكر حقه، وبلاغات الأعطال</div></div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {manage && <button className="btn primary" onClick={() => setEdit(null)}><Icon name="plus" /> جهاز جديد</button>}
          <button className="btn" disabled={!chosen.length || busy} onClick={() => print(chosen)}><Icon name="download" size={16} /> طباعة ستيكرات ({chosen.length})</button>
        </div>
      </div>
      <Tabs on="units" />
      <div className="grid stats" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="label">الأجهزة</div><div className="value">{(units || []).filter((u) => !branch || u.branch_id === branch).length}</div></div>
        <div className="card stat"><div className="label">خربانة</div><div className="value" style={{ color: 'var(--red)' }}>{c('broken')}</div></div>
        <div className="card stat"><div className="label">فيها مشكلة / في الصيانة</div><div className="value" style={{ color: 'var(--amber)' }}>{c('issue') + c('repair')}</div></div>
        <Link to="/equipment/reports" className="card stat" style={{ textDecoration: 'none', color: 'inherit' }}><div className="label">بلاغات مفتوحة</div><div className="value">{open.length}{open.some((r) => r.urgent) ? ' 🚨' : ''}</div></Link>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 12, gap: 8 }}>
        <select className="input" style={{ maxWidth: 190, height: 42 }} value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">كل الفروع</option>{Object.values(branches).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <select className="input" style={{ maxWidth: 190, height: 42 }} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">كل الأنواع</option>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.ar}</option>)}</select>
        <select className="input" style={{ maxWidth: 160, height: 42 }} value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="">كل الحالات</option>{Object.entries(STATUS).filter(([k]) => k !== 'retired').map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
        <input className="input" style={{ maxWidth: 220, height: 42 }} placeholder="بحث: رقم، ماركة، سيريال…" value={q} onChange={(e) => setQ(e.target.value)} />
        {list.length > 0 && <button className="chip" onClick={() => setSel(sel.length === list.length ? [] : list.map((u) => u.id))}>{sel.length === list.length ? 'شيل التحديد' : 'حدد الكل'}</button>}
      </div>

      <div className="card table-wrap">
        {units === null ? <div className="empty">…</div> : list.length === 0 ? (
          <div className="empty">{units.length ? 'ما فيه أجهزة بهالفلتر' : 'ما فيه أجهزة لين الحين. اضغط "جهاز جديد" وابدأ بالفرع الأول: صوّر الجهاز ولوحة السيريال، واطبع الستيكر.'}</div>
        ) : (
          <table>
            <thead><tr><th /><th>الرقم</th><th>الجهاز</th><th>الفرع</th><th>الستيشن / المكان</th><th>الحالة</th><th>الفني</th><th /></tr></thead>
            <tbody>
              {list.map((u) => {
                const s = STATUS[u.status] || STATUS.ok
                const n = open.filter((r) => r.equipment_id === u.id).length
                return (
                  <tr key={u.id}>
                    <td><input type="checkbox" checked={sel.includes(u.id)} onChange={() => toggle(u.id)} aria-label="تحديد" /></td>
                    <td className="ltr" style={{ fontWeight: 700 }}><Link to={'/equipment/u/' + u.code}>{u.code}</Link></td>
                    <td>{KINDS[u.kind]?.icon} {kindName(u.kind)}{u.name ? <div className="cell-sub">{u.name}</div> : null}{u.brand || u.model ? <div className="cell-sub">{[u.brand, u.model].filter(Boolean).join(' ')}</div> : null}</td>
                    <td>{branches[u.branch_id]?.name || '—'}</td>
                    <td>{STATIONS[u.station] || '—'}{u.location_note ? <div className="cell-sub">{u.location_note}</div> : null}</td>
                    <td><span className={'pill ' + s[1]}>{s[0]}</span>{n ? <div className="cell-sub">{n} بلاغ مفتوح</div> : null}</td>
                    <td>{u.tech_name || (u.tech_phone ? '' : '—')}{u.tech_phone ? <div className="cell-sub ltr">{u.tech_phone}</div> : null}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn" style={{ minHeight: 34 }} onClick={() => print([u])}>ستيكر</button>{' '}
                      {manage && <button className="btn" style={{ minHeight: 34 }} onClick={() => setEdit(u)}>تعديل</button>}
                    </td>
                  </tr>)
              })}
            </tbody>
          </table>)}
      </div>
      {edit !== undefined && <UnitSheet unit={edit} branches={branches} onClose={() => setEdit(undefined)} onSaved={load} />}
    </div>
  )
}

// ---------- reports list ----------
export function EquipmentReports() {
  const branches = useBranches()
  const [rows, setRows] = useState(null)
  const [f, setF] = useState('active')
  const [branch, setBranch] = useState('')
  useEffect(() => {
    let qy = supabase.from('equipment_reports').select('*, equipment(code,kind,name), reporter:employees!equipment_reports_reported_by_fkey(full_name)').order('reported_at', { ascending: false }).limit(300)
    if (f === 'active') qy = qy.in('status', ['open', 'repair'])
    qy.then(({ data }) => setRows(data || []))
  }, [f])
  const list = (rows || []).filter((r) => !branch || r.branch_id === branch)
  const cost = list.reduce((s, r) => s + Number(r.fix_cost || 0), 0)
  return (
    <div>
      <div className="page-head"><div><h1>المعدات والأعطال</h1><div className="sub">البلاغات توصلكم أول ما الموظف يبلّغ</div></div></div>
      <Tabs on="reports" />
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 12, gap: 8 }}>
        <div className="chips">{[['active', 'المفتوحة'], ['all', 'الكل']].map(([k, t]) => <button key={k} className={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{t}</button>)}</div>
        <select className="input" style={{ maxWidth: 190, height: 42 }} value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">كل الفروع</option>{Object.values(branches).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        {f === 'all' && cost > 0 && <span className="sub">تكلفة الإصلاح بهالقائمة: {money(cost)} د.ك</span>}
      </div>
      <div className="card">
        {rows === null ? <div className="empty">…</div> : list.length === 0 ? <div className="empty">ما فيه بلاغات مفتوحة ✓</div> : list.map((r) => {
          const s = RSTATUS[r.status]
          return (
            <Link key={r.id} to={'/equipment/reports/' + r.id} className="list-item" style={{ textDecoration: 'none', color: 'inherit', borderBottom: '1px solid var(--line)' }}>
              <div style={{ fontSize: 26 }}>{r.urgent ? '🚨' : KINDS[r.equipment?.kind]?.icon}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{kindName(r.equipment?.kind)} <span className="ltr">{r.equipment?.code}</span> · {RKIND[r.kind]}</div>
                <div className="sub">{branches[r.branch_id]?.name} · {fmtDate(r.reported_at)} {fmtTime(r.reported_at)} · {r.reporter?.full_name || ''}</div>
                {(r.description_ar || r.description) && <div className="sub" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.description_ar || r.description}</div>}
              </div>
              <span className={'pill ' + s[1]}>{s[0]}</span>
            </Link>)
        })}
      </div>
    </div>
  )
}

// ---------- one report ----------
export function EquipmentReport() {
  const { id } = useParams()
  const { can } = useAccess()
  const [r, setR] = useState(undefined)
  const [ev, setEv] = useState([])
  const [act, setAct] = useState(null)
  const [cost, setCost] = useState('')
  const [vendor, setVendor] = useState('')
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => {
    supabase.from('equipment_reports').select('*, equipment(*), branches(name), reporter:employees!equipment_reports_reported_by_fkey(full_name,phone), mover:employees!equipment_reports_food_moved_by_fkey(full_name)')
      .eq('id', id).maybeSingle().then(({ data }) => setR(data || null))
    supabase.from('equipment_events').select('*, by:employees(full_name)').eq('report_id', id).order('at').then(({ data }) => setEv(data || []))
  }, [id])
  useEffect(() => { load() }, [load])
  const photos = useSigned(r?.photo_paths || [])
  if (r === undefined) return <div className="center sub">…</div>
  if (!r) return <div className="card empty">البلاغ مو موجود أو ما عندك صلاحية</div>
  const q = r.equipment
  const manage = can('manage_equipment') || can('equipment_alerts')
  const s = RSTATUS[r.status]
  const done = ['fixed', 'closed'].includes(r.status)
  const setStatus = async (status) => {
    setErr(''); setBusy(true)
    const { error } = await supabase.rpc('equipment_report_update', { p_id: r.id, p_status: status, p_cost: cost === '' ? null : Number(cost), p_vendor: vendor || null, p_notes: notes || null })
    setBusy(false)
    if (error) setErr(errMsg(error)); else { setAct(null); load() }
  }
  const moved = async () => { const { error } = await supabase.rpc('equipment_food_moved', { p_id: r.id }); if (error) setErr(errMsg(error)); else load() }
  const waText = encodeURIComponent([`بلاغ عطل — لوكارب`, `الفرع: ${r.branches?.name}`, `الجهاز: ${kindName(q.kind)} ${q.code}${q.brand ? ' (' + [q.brand, q.model].filter(Boolean).join(' ') + ')' : ''}`,
    q.serial_no ? `S/N: ${q.serial_no}` : '', `المشكلة: ${RKIND[r.kind]}`, r.description_ar || r.description ? `التفاصيل: ${r.description_ar || r.description}` : ''].filter(Boolean).join('\n'))
  const WA = { sent: 'وصل للفني على الواتساب ✓', sent_template: 'وصل للفني على الواتساب (رسالة قالب) ✓', failed: 'ما وصل للفني على الواتساب', no_tech: 'ما فيه رقم فني لهالجهاز' }
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="page-head"><div>
        <h1>{r.urgent ? '🚨 ' : ''}{kindName(q.kind)} <span className="ltr">{q.code}</span></h1>
        <div className="sub">{r.branches?.name} · {RKIND[r.kind]} · <span className={'pill ' + s[1]}>{s[0]}</span></div></div>
        <Link className="btn" to="/equipment/reports">كل البلاغات</Link></div>

      {r.urgent && !done && <div className={r.food_moved_at ? 'notice' : 'warn'} style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        {r.food_moved_at ? `الأكل انتقل ✓ (${r.mover?.full_name || ''} · ${fmtTime(r.food_moved_at)})` : 'جهاز تبريد واقف: الأكل اللي جواه لازم ينتقل لثلاجة ثانية. الفرع ما أكّد للحين.'}
        {!r.food_moved_at && <button className="btn" style={{ marginInlineStart: 8, minHeight: 32 }} onClick={moved}>تأكيد إن الأكل انتقل</button>}
      </div>}

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="sub">بلّغ: {r.reporter?.full_name || '—'} · {fmtDate(r.reported_at)} {fmtTime(r.reported_at)}</div>
        {r.description && <p style={{ margin: '8px 0', whiteSpace: 'pre-wrap' }}>{r.description}</p>}
        {r.description_ar && r.description_ar !== r.description && <p className="sub" style={{ whiteSpace: 'pre-wrap' }}>بالعربي: {r.description_ar}</p>}
        {r.photo_paths?.length > 0 && <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {r.photo_paths.map((p) => photos[p] ? <a key={p} href={photos[p]} target="_blank" rel="noreferrer"><img src={photos[p]} alt="" style={{ height: 120, borderRadius: 8 }} /></a> : null)}</div>}
      </div>

      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>الجهاز</div>
        <div className="sub">{[q.brand, q.model].filter(Boolean).join(' ') || '—'}{q.serial_no ? ` · S/N ${q.serial_no}` : ''}{q.location_note ? ` · ${q.location_note}` : ''}{STATIONS[q.station] ? ` · ${STATIONS[q.station]}` : ''}</div>
        {q.warranty_until && <div className="sub">الضمان لين {fmtDate(q.warranty_until)}{q.warranty_until >= new Date().toISOString().slice(0, 10) ? ' (ساري ✓)' : ' (منتهي)'}</div>}
        <div className="sub">الفني: {q.tech_name || '—'} {q.tech_phone ? <span className="ltr">{q.tech_phone}</span> : null}</div>
        {r.wa_status && <div className="sub">{WA[r.wa_status] || r.wa_status}{r.wa_error ? ` (${r.wa_error})` : ''}</div>}
        <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {q.tech_phone && <a className="btn" href={`https://wa.me/${q.tech_phone.length === 8 ? '965' + q.tech_phone : q.tech_phone}?text=${waText}`} target="_blank" rel="noreferrer"><Icon name="chat" size={16} /> واتساب للفني من جوالي</a>}
          <Link className="btn" to={'/equipment/u/' + q.code}>صفحة الجهاز</Link>
        </div>
      </div>

      {manage && !done && <div className="card" style={{ marginBottom: 12 }}>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {r.status === 'open' && <button className="btn" disabled={busy} onClick={() => setStatus('repair')}>🔧 في الصيانة</button>}
          <button className="btn primary" disabled={busy} onClick={() => setAct(act === 'fixed' ? null : 'fixed')}>✅ تصلّح</button>
          <button className="btn" disabled={busy} onClick={() => setAct(act === 'closed' ? null : 'closed')}>مو مشكلة / إقفال</button>
        </div>
        {act && <div className="form" style={{ marginTop: 10 }}>
          {act === 'fixed' && <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="field"><label htmlFor="rc">التكلفة (د.ك)</label><input id="rc" type="number" step="0.001" min="0" className="input" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
            <div className="field"><label htmlFor="rv">مين صلّحه</label><input id="rv" className="input" value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder={q.tech_name || ''} /></div></div>}
          <div className="field"><label htmlFor="rn">ملاحظة</label><input id="rn" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={act === 'fixed' ? 'وش انعمل' : 'ليش انقفل'} /></div>
          <button className="btn primary" disabled={busy} onClick={() => setStatus(act)}>{busy ? <span className="spinner" /> : null} حفظ</button>
        </div>}
        {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}
      </div>}
      {done && (r.fix_cost != null || r.fix_vendor || r.fix_notes) && <div className="card" style={{ marginBottom: 12 }}>
        <div className="sub">{r.fix_cost != null ? `التكلفة ${money(r.fix_cost)} د.ك` : ''}{r.fix_vendor ? ` · ${r.fix_vendor}` : ''}{r.fix_notes ? ` · ${r.fix_notes}` : ''}</div></div>}

      <div className="card">
        <div style={{ fontWeight: 600, marginBottom: 6 }}>السجل</div>
        {ev.map((e) => <div key={e.id} className="sub" style={{ padding: '3px 0' }}>• {fmtDate(e.at)} {fmtTime(e.at)} · {({ reported: 'بلاغ', reported_again: 'بلاغ مكرر', repair: 'في الصيانة', fixed: 'تصلّح', closed: 'انقفل', open: 'انفتح من جديد', food_moved: 'الأكل انتقل' })[e.kind] || e.kind}{e.by?.full_name ? ` · ${e.by.full_name}` : ''}{e.note ? ` · ${e.note}` : ''}</div>)}
      </div>
    </div>
  )
}

// ---------- the QR page: what staff see after scanning a sticker ----------
export function EquipmentUnit() {
  const { code } = useParams()
  const { can, access } = useAccess()
  const w = useW()
  const { dir } = useLang()
  const [u, setU] = useState(undefined)
  const [branch, setBranch] = useState(null)
  const [openR, setOpenR] = useState([])
  const [kind, setKind] = useState('')
  const [text, setText] = useState('')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [sent, setSent] = useState(null)
  const load = useCallback(() => {
    supabase.from('equipment').select('*').eq('code', String(code || '').toUpperCase()).maybeSingle().then(({ data }) => {
      setU(data || null)
      if (data) {
        supabase.from('branches').select('name,name_en').eq('id', data.branch_id).maybeSingle().then(({ data: b }) => setBranch(b))
        supabase.from('equipment_reports').select('id,kind,status,reported_at,urgent').eq('equipment_id', data.id).in('status', ['open', 'repair']).then(({ data: r }) => setOpenR(r || []))
      }
    })
  }, [code])
  useEffect(() => { load() }, [load])
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  if (u === undefined) return <div className="center sub">…</div>
  if (!u) return <div className="card empty" dir={dir}>{w('الجهاز مو موجود أو ما عندك صلاحية')}</div>
  const canReport = access?.is_owner || can('equipment_report') || can('manage_equipment') || can('equipment_alerts') || (access?.employee?.is_branch_manager && access.employee.branch_id === u.branch_id)
  const manage = can('manage_equipment') || can('equipment_alerts')
  const s = STATUS[u.status] || STATUS.ok

  const send = async () => {
    if (!kind) { setErr(w('اختار نوع المشكلة')); return }
    setErr(''); setBusy(true)
    try {
      const paths = []
      for (const f of files) paths.push(await uploadPhoto(u.branch_id, f, 'reports'))
      const { data: rid, error } = await supabase.rpc('equipment_report', { p_equipment: u.id, p_kind: kind, p_text: text || null, p_photos: paths })
      if (error) throw error
      setSent({ id: rid, urgent: kind === 'broken' && ['fridge', 'freezer', 'chiller'].includes(u.kind) })
      setKind(''); setText(''); setFiles([]); load()
    } catch (e) { setErr(errMsg(e)) }
    setBusy(false)
  }
  const moved = async () => { const { error } = await supabase.rpc('equipment_food_moved', { p_id: sent.id }); if (error) setErr(errMsg(error)); else setSent({ ...sent, urgent: false, moved: true }) }

  return (
    <div style={{ maxWidth: 520, margin: '0 auto' }} dir={dir}>
      <div className="card" style={{ textAlign: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 48 }}>{KINDS[u.kind]?.icon}</div>
        <div style={{ fontSize: 26, fontWeight: 800 }} className="ltr">{u.code}</div>
        <div>{kindName(u.kind)} · {KINDS[u.kind]?.en}{u.name ? ` · ${u.name}` : ''}</div>
        <div className="sub">{branch?.name}{branch?.name_en ? ` · ${branch.name_en}` : ''}{u.location_note ? ` · ${u.location_note}` : ''}</div>
        {temp(u) && <div style={{ marginTop: 8 }}>{w('الحرارة المسموحة')}: <b className="ltr">{temp(u)}</b></div>}
        <div style={{ marginTop: 8 }}><span className={'pill ' + s[1]}>{s[0]}</span></div>
        {openR.length > 0 && <div className="sub" style={{ marginTop: 6 }}>{w('بلاغ مفتوح')}: {openR.length}{manage && <> · <Link to={'/equipment/reports/' + openR[0].id}>افتح</Link></>}</div>}
        {manage && <div style={{ marginTop: 8 }}><Link to="/equipment" className="sub">سجل المعدات</Link></div>}
      </div>

      {sent ? (
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>{w('وصل البلاغ للإدارة ✓')}</div>
          {sent.urgent && <div className="warn" style={{ margin: '8px 0', flexDirection: 'column', alignItems: 'stretch' }}>
            <div style={{ fontWeight: 700, marginBottom: 8 }}>{w('انقل الأكل اللي جوا لثلاجة ثانية الحين')}</div>
            <button className="btn primary block" onClick={moved}>{w('نقلت الأكل')}</button></div>}
          {sent.moved && <div className="notice">{w('شكراً')} ✓</div>}
          {err && <div className="error">{err}</div>}
        </div>
      ) : canReport ? (
        <div className="card form">
          <div style={{ fontWeight: 700, fontSize: 18 }}>{w('بلّغ عن مشكلة')}</div>
          <div className="sub">{w('وش المشكلة؟')}</div>
          <div style={{ display: 'grid', gap: 8 }}>
            {[['broken', '🛑'], ['issue', '⚠️'], ['missing', '🧰']].map(([k, ic]) => (
              <button key={k} type="button" className={'chip' + (kind === k ? ' on' : '')} style={{ minHeight: 56, fontSize: 17, textAlign: 'start', padding: '0 16px' }} onClick={() => setKind(k)}>
                {ic} {w(RKIND[k])}</button>))}
          </div>
          <label className="upload" style={{ height: 96 }}>
            <input type="file" accept="image/*" capture="environment" multiple onChange={(e) => { setFiles((x) => [...x, ...e.target.files].slice(0, 4)); e.target.value = '' }} />
            {files.length ? <div className="row" style={{ gap: 6 }}>{previews.map((p) => <img key={p} src={p} alt="" style={{ position: 'static', width: 'auto', height: 70, borderRadius: 6 }} />)}</div> : <><Icon name="camera" /> {w('صوّر المشكلة')}</>}
          </label>
          <textarea className="input" rows={3} style={{ height: 'auto', paddingTop: 10 }} placeholder={w('اكتب وش صاير (بأي لغة)')} value={text} onChange={(e) => setText(e.target.value)} />
          {err && <div className="error">{err}</div>}
          <button className="btn primary block" style={{ minHeight: 52, fontSize: 17 }} disabled={busy} onClick={send}>{busy ? <span className="spinner" /> : null} {w('أرسل البلاغ')}</button>
        </div>
      ) : null}
    </div>
  )
}

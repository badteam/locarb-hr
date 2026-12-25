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
  'حصر المعدات': { en: 'Equipment count', hi: 'उपकरण गिनती', ne: 'उपकरण गणना' },
  'صوّر كل جهاز في الفرع: ثلاجات، تشيلرات، جريل، أفران، مايكرويف…': { en: 'Photograph every machine in the branch: fridges, chillers, grills, ovens, microwaves…', hi: 'शाखा की हर मशीन की फोटो लें: फ्रिज, चिलर, ग्रिल, ओवन, माइक्रोवेव…', ne: 'शाखाको हरेक मेसिनको फोटो खिच्नुहोस्: फ्रिज, चिलर, ग्रिल, ओभन, माइक्रोवेभ…' },
  'صوّر جهاز': { en: 'Photograph a machine', hi: 'मशीन की फोटो लें', ne: 'मेसिनको फोटो खिच्नुहोस्' },
  'يتعرّف على الجهاز…': { en: 'Recognising the machine…', hi: 'मशीन पहचान रहा है…', ne: 'मेसिन चिन्दैछ…' },
  'النوع': { en: 'Type', hi: 'प्रकार', ne: 'प्रकार' },
  'اسم الجهاز': { en: 'Machine name', hi: 'मशीन का नाम', ne: 'मेसिनको नाम' },
  'وين مكانه؟': { en: 'Where is it?', hi: 'यह कहाँ है?', ne: 'यो कहाँ छ?' },
  'مثل: جنب الجريل يمين': { en: 'e.g. right of the grill', hi: 'जैसे: ग्रिल के दाईं ओर', ne: 'जस्तै: ग्रिलको दायाँ' },
  'الستيشن': { en: 'Station', hi: 'स्टेशन', ne: 'स्टेसन' },
  'صوّر لوحة السيريال (لو فيه)': { en: 'Photo of the serial plate (if any)', hi: 'सीरियल प्लेट की फोटो (अगर है)', ne: 'सिरियल प्लेटको फोटो (भए)' },
  'أضف': { en: 'Add', hi: 'जोड़ें', ne: 'थप्नुहोस्' },
  'إلغاء': { en: 'Cancel', hi: 'रद्द करें', ne: 'रद्द गर्नुहोस्' },
  'انضاف ✓ صوّر اللي بعده': { en: 'Added ✓ Photograph the next one', hi: 'जुड़ गया ✓ अगली मशीन की फोटो लें', ne: 'थपियो ✓ अर्को मेसिनको फोटो खिच्नुहोस्' },
  'اللي انصوّر في الفرع': { en: 'Already photographed in this branch', hi: 'इस शाखा में पहले से फोटो', ne: 'यो शाखामा पहिले नै खिचिएको' },
  'شوف قبل لا تصوّر — لا تكرر نفس الجهاز': { en: 'Check first — do not repeat the same machine', hi: 'पहले देखें — एक ही मशीन दोबारा नहीं', ne: 'पहिले हेर्नुहोस् — एउटै मेसिन दोहोर्याउनुहोस्' },
  'صوّرت': { en: 'You added', hi: 'आपने जोड़ा', ne: 'तपाईंले थप्नुभयो' },
  'الفرع كله': { en: 'Whole branch', hi: 'पूरी शाखा', ne: 'पूरै शाखा' },
  'الفرع': { en: 'Branch', hi: 'शाखा', ne: 'शाखा' },
  'ستيشن الجريل': { en: 'Grill station', hi: 'ग्रिल स्टेशन', ne: 'ग्रिल स्टेसन' },
  'الستيشن البارد': { en: 'Cold station', hi: 'कोल्ड स्टेशन', ne: 'कोल्ड स्टेसन' },
  'الطبخ الحار': { en: 'Hot cooking', hi: 'गरम खाना', ne: 'तातो खाना' },
  'التحضير': { en: 'Prep', hi: 'तैयारी', ne: 'तयारी' },
  'الباريستا': { en: 'Barista', hi: 'बरिस्ता', ne: 'बरिस्ता' },
  'الكاشير': { en: 'Cashier', hi: 'कैशियर', ne: 'क्यासियर' },
  'المخزن': { en: 'Store room', hi: 'स्टोर', ne: 'स्टोर' },
  'ثاني': { en: 'Other', hi: 'अन्य', ne: 'अन्य' },
  'ثلاجة': { en: 'Fridge', hi: 'फ्रिज', ne: 'फ्रिज' }, 'فريزر': { en: 'Freezer', hi: 'फ्रीज़र', ne: 'फ्रिजर' },
  'تشيلر أرضي': { en: 'Under-counter chiller', hi: 'अंडर-काउंटर चिलर', ne: 'अन्डर-काउन्टर चिलर' }, 'جريل': { en: 'Grill', hi: 'ग्रिल', ne: 'ग्रिल' },
  'شوّاية فحم': { en: 'Charcoal grill', hi: 'कोयले की ग्रिल', ne: 'कोइलाको ग्रिल' }, 'فرن حراري بالهواء': { en: 'Convection oven', hi: 'कन्वेक्शन ओवन', ne: 'कन्भेक्सन ओभन' },
  'مايكرويف': { en: 'Microwave', hi: 'माइक्रोवेव', ne: 'माइक्रोवेभ' }, 'جهاز ثاني': { en: 'Other machine', hi: 'दूसरी मशीन', ne: 'अर्को मेसिन' },
  'ما قدر يتعرّف، اختار النوع واكتب الاسم': { en: 'Could not recognise it — choose the type and write the name', hi: 'पहचान नहीं हुई — प्रकार चुनें और नाम लिखें', ne: 'चिनिएन — प्रकार छान्नुहोस् र नाम लेख्नुहोस्' },
  'تعديل': { en: 'Edit', hi: 'बदलें', ne: 'सम्पादन' },
  'تعديل الجهاز': { en: 'Edit machine', hi: 'मशीन बदलें', ne: 'मेसिन सम्पादन' },
  'غيّر الصورة': { en: 'Change photo', hi: 'फोटो बदलें', ne: 'फोटो बदल्नुहोस्' },
  'احفظ التعديل': { en: 'Save changes', hi: 'बदलाव सेव करें', ne: 'परिवर्तन सेभ गर्नुहोस्' },
  'احذف': { en: 'Delete', hi: 'हटाएँ', ne: 'मेटाउनुहोस्' },
  'تحذف هالجهاز من الحصر؟': { en: 'Delete this machine from the count?', hi: 'इस मशीन को गिनती से हटाएँ?', ne: 'यो मेसिन गणनाबाट मेटाउने?' },
  'انحفظ التعديل ✓': { en: 'Changes saved ✓', hi: 'बदलाव सेव हो गए ✓', ne: 'परिवर्तन सेभ भयो ✓' },
  'انحذف ✓': { en: 'Deleted ✓', hi: 'हटा दिया ✓', ne: 'मेटाइयो ✓' },
  'يستنى المراجعة': { en: 'Waiting for review', hi: 'समीक्षा बाकी', ne: 'समीक्षा बाँकी' },
}
Object.assign(W, {
  'شغال': { en: 'Working', hi: 'चालू', ne: 'चलिरहेको' }, 'فيه مشكلة': { en: 'Has a problem', hi: 'समस्या है', ne: 'समस्या छ' },
  'خربان': { en: 'Broken', hi: 'खराब', ne: 'बिग्रिएको' }, 'في الصيانة': { en: 'In repair', hi: 'मरम्मत में', ne: 'मर्मतमा' }, 'مستبعد': { en: 'Retired', hi: 'हटाया गया', ne: 'हटाइएको' },
})
function useW() {
  const { lang } = useLang()
  return useCallback((s) => (lang === 'ar' ? s : W[s]?.[lang] || W[s]?.en || s), [lang])
}

async function uploadPhoto(branchId, file, folder, kind = 'photo') {
  const f = await compressImage(file, kind) // serial plates use 'doc' so the AI can still read them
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

// small photo of the device; falls back to the kind icon when there is no photo
function Thumb({ url, kind, size = 52, urgent }) {
  return (
    <div style={{ position: 'relative', width: size, height: size, flex: '0 0 auto', borderRadius: 10, overflow: 'hidden', background: 'var(--surface-2, #f1f1ef)', display: 'grid', placeItems: 'center', fontSize: Math.round(size / 2) }}>
      {url ? <img src={url} alt="" loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} /> : <span>{KINDS[kind]?.icon || '🔧'}</span>}
      {urgent && <span style={{ position: 'absolute', top: -2, insetInlineEnd: -2, fontSize: 16 }}>🚨</span>}
    </div>
  )
}

// ---------- stickers: 10 × 7.5 cm (same look as the print files of Dec 2026) ----------
async function printStickers(units, branches) {
  const base = window.location.origin + import.meta.env.BASE_URL + 'equipment/u/'
  const qrs = await Promise.all(units.map((u) => QRCode.toDataURL(base + u.code, { margin: 0, width: 520, errorCorrectionLevel: 'Q' })))
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  const tmp = (u) => (u.min_temp != null && u.max_temp != null ? `${u.min_temp} to ${u.max_temp}°C` : u.max_temp != null ? `${u.max_temp}°C or colder` : '')
  const body = units.map((u, i) => {
    const b = branches[u.branch_id] || {}
    return `<div class="st"><div class="q"><img src="${qrs[i]}"></div>
      <div class="t"><div class="top"><div class="br">${esc(b.name_en || '')}<span>${esc(b.name || '')}</span></div><img src="https://locarbkw.com/images/lor.png"></div>
      <div class="en">${esc(u.name_en || KINDS[u.kind]?.en || '')}</div><div class="ar">${esc(u.name || kindName(u.kind))}</div>
      <div class="m">${esc([u.brand, u.model].filter(Boolean).join(' '))}</div>${tmp(u) ? `<div class="tp">${esc(tmp(u))}</div>` : ''}</div>
      <div class="ft"><div class="code">${esc(u.code)}</div><div class="s">Not working? Scan me<br><span dir="rtl">خربان؟ امسح الكود</span></div></div></div>`
  }).join('')
  const w = window.open('', '_blank')
  if (!w) { alert('اسمح بفتح النوافذ المنبثقة للطباعة'); return }
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>ستيكرات المعدات</title><style>
    @page{size:100mm 75mm;margin:0}*{box-sizing:border-box;margin:0}body{font-family:Tahoma,Arial,sans-serif;color:#16190F;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .st{width:100mm;height:75mm;padding:4mm;display:grid;grid-template:minmax(0,1fr) 17mm/43mm minmax(0,1fr);column-gap:4mm;row-gap:3mm;page-break-after:always;overflow:hidden}
    .q img{width:43mm;height:43mm;display:block}.t{display:flex;flex-direction:column;min-width:0;overflow:hidden}
    .top{display:flex;justify-content:space-between;height:12.5mm;flex:none}.top img{height:12.5mm}.br{font-weight:700;font-size:3.3mm;line-height:1.35}.br span{display:block}
    .en{font-weight:700;font-size:4.5mm;line-height:1.12;margin-top:2mm}.ar{font-weight:700;font-size:3.8mm;line-height:1.25;direction:rtl;text-align:left;margin-top:1mm}
    .m{font-size:2.8mm;margin-top:auto}.tp{font-weight:900;font-size:4.2mm;margin-top:1mm}
    .ft{grid-column:1/3;background:#16190F;color:#fff;border-radius:3mm;padding:0 4.5mm;display:flex;align-items:center;justify-content:space-between;white-space:nowrap}
    .code{font-weight:900;font-size:7mm}.s{text-align:right;font-weight:700;font-size:3.5mm;line-height:1.4}
    @media screen{body{background:#ddd}.st{background:#fff;margin:4mm auto;box-shadow:0 1px 4px #0003}}
  </style></head><body>${body}<script>window.onload=()=>setTimeout(()=>window.print(),300)</script></body></html>`)
  w.document.close()
}

// ---------- add / edit a unit ----------
function UnitSheet({ unit, branches, onClose, onSaved }) {
  const blank = { branch_id: '', kind: 'fridge', name: '', name_en: '', station: '', location_note: '', brand: '', model: '', serial_no: '', purchase_date: '', purchase_cost: '',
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
      const path = await uploadPhoto(f.branch_id, file, 'units', which === 'plate_path' ? 'doc' : 'photo')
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
    const row = { branch_id: f.branch_id, kind: f.kind, name: f.name || null, name_en: f.name_en || null, station: f.station || null, location_note: f.location_note || null,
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
          <div className="field"><label htmlFor="ene">الاسم بالإنجليزي (للستيكر)</label><input id="ene" className="input ltr" value={f.name_en} onChange={set('name_en')} placeholder="Sauce fridge" /></div>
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
      <Link to="/equipment/census-review" className={'chip' + (on === 'census' ? ' on' : '')} style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', color: 'inherit' }}>الحصر من الموظفين</Link>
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
  const uthumbs = useSigned(list.map((u) => u.photo_path))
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
                    <td><div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'nowrap' }}><Link to={'/equipment/u/' + u.code}><Thumb url={uthumbs[u.photo_path]} kind={u.kind} size={56} /></Link><div style={{ minWidth: 0 }}>{u.name || kindName(u.kind)}<div className="cell-sub">{KINDS[u.kind]?.icon} {kindName(u.kind)}</div>{u.brand || u.model ? <div className="cell-sub">{[u.brand, u.model].filter(Boolean).join(' ')}</div> : null}</div></div></td>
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
    let qy = supabase.from('equipment_reports').select('*, equipment(code,kind,name,photo_path), reporter:employees!equipment_reports_reported_by_fkey(full_name)').order('reported_at', { ascending: false }).limit(300)
    if (f === 'active') qy = qy.in('status', ['open', 'repair'])
    qy.then(({ data }) => setRows(data || []))
  }, [f])
  const list = (rows || []).filter((r) => !branch || r.branch_id === branch)
  const cost = list.reduce((s, r) => s + Number(r.fix_cost || 0), 0)
  const rthumbs = useSigned(list.map((r) => r.equipment?.photo_path))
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
              <Thumb url={rthumbs[r.equipment?.photo_path]} kind={r.equipment?.kind} size={56} urgent={r.urgent} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{r.equipment?.name || kindName(r.equipment?.kind)} <span className="ltr">{r.equipment?.code}</span> · {RKIND[r.kind]}</div>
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
  const { can, canMoney } = useAccess()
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
      {done && ((r.fix_cost != null && (canMoney || manage)) || r.fix_vendor || r.fix_notes) && <div className="card" style={{ marginBottom: 12 }}>
        <div className="sub">{r.fix_cost != null && (canMoney || manage) ? `التكلفة ${money(r.fix_cost)} د.ك` : ''}{r.fix_vendor ? ` · ${r.fix_vendor}` : ''}{r.fix_notes ? ` · ${r.fix_notes}` : ''}</div></div>}

      <div className="card">
        <div style={{ fontWeight: 600, marginBottom: 6 }}>السجل</div>
        {ev.map((e) => <div key={e.id} className="sub" style={{ padding: '3px 0' }}>• {fmtDate(e.at)} {fmtTime(e.at)} · {({ reported: 'بلاغ', reported_again: 'بلاغ مكرر', repair: 'في الصيانة', fixed: 'تصلّح', closed: 'انقفل', open: 'انفتح من جديد', food_moved: 'الأكل انتقل' })[e.kind] || e.kind}{e.by?.full_name ? ` · ${e.by.full_name}` : ''}{(() => { const n = canMoney || manage ? e.note : String(e.note || '').replace(/^-?[\d.]+ د\.ك(?: · )?/, ''); return n ? ` · ${n}` : '' })()}</div>)}
      </div>
    </div>
  )
}

// ---------- the QR page: what staff see after scanning a sticker ----------
export function EquipmentUnit() {
  const { code } = useParams()
  const { can, access } = useAccess()
  const w = useW()
  const { dir, lang } = useLang()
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
    supabase.from('equipment').select('*').eq('code', String(code || '').toUpperCase()).maybeSingle().then(async ({ data }) => {
      // someone helping in another branch can't read that branch's register: ask only for what the report page needs
      if (!data) {
        const { data: card } = await supabase.rpc('equipment_card', { p_code: String(code || '') })
        if (card) { const { branch: b, ...unit } = card; setBranch(b); setOpenR([]); setU(unit) } else setU(null)
        return
      }
      setU(data)
      {
        supabase.from('branches').select('name,name_en').eq('id', data.branch_id).maybeSingle().then(({ data: b }) => setBranch(b))
        supabase.from('equipment_reports').select('id,kind,status,reported_at,urgent').eq('equipment_id', data.id).in('status', ['open', 'repair']).then(({ data: r }) => setOpenR(r || []))
      }
    })
  }, [code])
  useEffect(() => { load() }, [load])
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  const uphoto = useSigned(u?.photo_path ? [u.photo_path] : [])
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
        <div style={{ display: 'grid', placeItems: 'center', marginBottom: 6 }}>{uphoto[u.photo_path] ? <img src={uphoto[u.photo_path]} alt="" style={{ width: 150, height: 150, objectFit: 'cover', borderRadius: 14 }} /> : <div style={{ fontSize: 48 }}>{KINDS[u.kind]?.icon}</div>}</div>
        <div style={{ fontSize: 26, fontWeight: 800 }} className="ltr">{u.code}</div>
        <div style={{ fontWeight: 700 }}>{lang === 'ar' ? u.name || kindName(u.kind) : u.name_en || (u.kind === 'other' && u.name) || w(kindName(u.kind))}</div>
        <div className="sub">{lang === 'ar' ? branch?.name : branch?.name_en || branch?.name}{u.location_note ? ` · ${u.location_note}` : ''}</div>
        {temp(u) && <div style={{ marginTop: 8 }}>{w('الحرارة المسموحة')}: <b className="ltr">{temp(u)}</b></div>}
        <div style={{ marginTop: 8 }}><span className={'pill ' + s[1]}>{w(s[0])}</span></div>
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

// ---------- حصر المعدات: staff photograph every unit in their branch ----------
export const censusLabel = (lang) => (lang === 'ar' ? 'حصر المعدات' : W['حصر المعدات'][lang] || W['حصر المعدات'].en)

export function EquipmentCensus() {
  const w = useW()
  const { dir } = useLang()
  const { access, can } = useAccess()
  const me = access?.employee?.id
  const [branchId, setBranchId] = useState(undefined)
  const [branchName, setBranchName] = useState('')
  const [branches, setBranches] = useState([])   // filled only for people allowed to census any branch
  const [rows, setRows] = useState([])
  const [draft, setDraft] = useState(null)   // { id?, photo, plate, kind, name, station, location, brand, model, serial, ai }
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')       // the confirmation line shown after add / edit / delete
  const canManage = can('manage_equipment')

  const load = useCallback(async () => {
    const { data: b } = await supabase.rpc('census_my_branch')
    setBranchId(b || null)
    if (!b) return
    supabase.from('branches').select('name,name_en').eq('id', b).maybeSingle().then(({ data }) => setBranchName(data ? data.name + (data.name_en ? ' · ' + data.name_en : '') : ''))
    const { data } = await supabase.from('equipment_census').select('id,kind,name,station,location_note,brand,model,serial_no,photo_path,plate_path,status,employee_id,created_at,unit:equipment(code)')
      .eq('branch_id', b).neq('status', 'rejected').order('created_at', { ascending: false }).limit(300)
    setRows(data || [])
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    supabase.rpc('census_can_roam').then(({ data }) => {
      if (data) supabase.rpc('census_branches').then(({ data: list }) => setBranches(list || []))
    })
  }, [])
  const pickBranch = async (id) => {
    if (!id || id === branchId) return
    setErr(''); setDone(''); setBusy('branch')
    const { error } = await supabase.rpc('census_set_branch', { p_branch: id })
    setBusy('')
    if (error) setErr(errMsg(error)); else { setRows([]); load() }
  }
  const thumbs = useSigned(rows.map((r) => r.photo_path))
  const dthumb = useSigned(draft ? [draft.photo, draft.plate] : [])

  const editable = (r) => r.status === 'pending' && (r.employee_id === me || canManage)
  const startEdit = (r) => {
    setErr(''); setDone('')
    setDraft({ id: r.id, photo: r.photo_path, plate: r.plate_path, kind: r.kind || 'other', name: r.name || '', station: r.station || '', location: r.location_note || '',
      brand: r.brand || '', model: r.model || '', serial: r.serial_no || '', ai: null })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  // editing: a new main photo replaces the old one; the AI only fills fields that are still empty
  const rephoto = async (file) => {
    if (!file || !draft) return
    setErr(''); setBusy('photo')
    try {
      const photo = await uploadPhoto(branchId, file, 'census')
      setDraft((x) => ({ ...x, photo }))
      setBusy('ai')
      const { data } = await supabase.functions.invoke('equipment-ai', { body: { action: 'identify', path: photo } })
      if (data?.ok) {
        const d = data.data || {}
        setDraft((x) => x && ({ ...x, kind: x.kind || (KINDS[d.kind] ? d.kind : 'other'), name: x.name || d.name_ar || '', brand: x.brand || d.brand || '', model: x.model || d.model || '', serial: x.serial || d.serial_no || '' }))
      }
    } catch (e) { setErr(errMsg(e)) }
    setBusy('')
  }
  const remove = async () => {
    if (!draft?.id || !window.confirm(w('تحذف هالجهاز من الحصر؟'))) return
    setErr(''); setBusy('del')
    const { error } = await supabase.rpc('census_delete', { p_id: draft.id })
    setBusy('')
    if (error) setErr(errMsg(error)); else { setDraft(null); setDone(w('انحذف ✓')); load() }
  }
  const shoot = async (file) => {
    if (!file || !branchId) return
    setErr(''); setDone(''); setBusy('photo')
    try {
      const photo = await uploadPhoto(branchId, file, 'census')
      setDraft({ photo, plate: null, kind: '', name: '', station: '', location: '', brand: '', model: '', serial: '', ai: null })
      setBusy('ai')
      const { data } = await supabase.functions.invoke('equipment-ai', { body: { action: 'identify', path: photo } })
      if (data?.ok) {
        const d = data.data || {}
        setDraft((x) => x && ({ ...x, kind: KINDS[d.kind] ? d.kind : 'other', name: d.name_ar || '', brand: d.brand || '', model: d.model || '', serial: d.serial_no || '', ai: d }))
      } else setErr(w('ما قدر يتعرّف، اختار النوع واكتب الاسم'))
    } catch (e) { setErr(errMsg(e)) }
    setBusy('')
  }
  const shootPlate = async (file) => {
    if (!file || !draft) return
    setBusy('plate')
    try {
      const plate = await uploadPhoto(branchId, file, 'census', 'doc')
      setDraft((x) => ({ ...x, plate }))
      const { data } = await supabase.functions.invoke('equipment-ai', { body: { action: 'identify', path: draft.photo, plate } })
      if (data?.ok) { const d = data.data || {}; setDraft((x) => ({ ...x, brand: d.brand || x.brand, model: d.model || x.model, serial: d.serial_no || x.serial, ai: { ...(x.ai || {}), plate: d } })) }
    } catch (e) { setErr(errMsg(e)) }
    setBusy('')
  }
  const add = async () => {
    if (!draft.kind) { setErr(w('النوع')); return }
    setErr(''); setBusy('save')
    const common = { p_photo: draft.photo, p_plate: draft.plate, p_kind: draft.kind, p_name: draft.name, p_station: draft.station,
      p_location: draft.location, p_brand: draft.brand || null, p_model: draft.model || null, p_serial: draft.serial || null }
    const { error } = draft.id
      ? await supabase.rpc('census_update', { p_id: draft.id, ...common })
      : await supabase.rpc('census_submit', { ...common, p_ai: draft.ai })
    setBusy('')
    if (error) setErr(errMsg(error)); else { setDone(w(draft.id ? 'انحفظ التعديل ✓' : 'انضاف ✓ صوّر اللي بعده')); setDraft(null); load() }
  }
  const mine = rows.filter((r) => r.employee_id === me).length

  if (branchId === undefined) return <div className="center sub">…</div>
  if (!branchId) return <div className="card empty" dir={dir}>{w('الجهاز مو موجود أو ما عندك صلاحية')}</div>
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }} dir={dir}>
      <div className="page-head"><div><h1>{w('حصر المعدات')}</h1><div className="sub">{w('صوّر كل جهاز في الفرع: ثلاجات، تشيلرات، جريل، أفران، مايكرويف…')}</div></div></div>
      <div className="grid stats" style={{ marginBottom: 12 }}>
        <div className="card stat"><div className="label">{w('الفرع')}</div>
          {branches.length > 1 ? (
            <select value={branchId} disabled={!!draft || !!busy} onChange={(e) => pickBranch(e.target.value)} style={{ fontWeight: 600, width: '100%' }}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.name_en ? ' · ' + b.name_en : ''}</option>)}
            </select>
          ) : <div style={{ fontWeight: 600 }}>{branchName}</div>}
        </div>
        <div className="card stat"><div className="label">{w('صوّرت')}</div><div className="value">{mine}</div></div>
        <div className="card stat"><div className="label">{w('الفرع كله')}</div><div className="value">{rows.length}</div></div>
      </div>

      {!draft ? (
        <div className="card" style={{ marginBottom: 12 }}>
          {done && <div className="notice" style={{ marginBottom: 10 }}>{done}</div>}
          <label className="btn primary block" style={{ minHeight: 64, fontSize: 18, position: 'relative' }}>
            <input type="file" accept="image/*" capture="environment" style={{ position: 'absolute', inset: 0, opacity: 0 }} onChange={(e) => { shoot(e.target.files[0]); e.target.value = '' }} />
            {busy ? <span className="spinner" /> : <Icon name="camera" />} {w('صوّر جهاز')}
          </label>
          {err && <div className="error" style={{ marginTop: 8 }}>{err}</div>}
        </div>
      ) : (
        <div className="card form" style={{ marginBottom: 12 }}>
          {draft.id && <div style={{ fontWeight: 700 }}>✏️ {w('تعديل الجهاز')}</div>}
          <div className="row" style={{ gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            {dthumb[draft.photo] && <img src={dthumb[draft.photo]} alt="" style={{ height: 110, borderRadius: 8 }} />}
            {dthumb[draft.plate] && <img src={dthumb[draft.plate]} alt="" style={{ height: 110, borderRadius: 8 }} />}
            {draft.id && <label className="btn" style={{ position: 'relative' }}>
              <input type="file" accept="image/*" capture="environment" style={{ position: 'absolute', inset: 0, opacity: 0 }} onChange={(e) => { rephoto(e.target.files[0]); e.target.value = '' }} />
              {busy === 'photo' ? <span className="spinner" /> : <Icon name="camera" size={16} />} {w('غيّر الصورة')}
            </label>}
          </div>
          {busy === 'ai' && <div className="sub"><span className="spinner" /> {w('يتعرّف على الجهاز…')}</div>}
          <div className="field"><span className="lbl">{w('النوع')}</span>
            <div className="chips">{Object.entries(KINDS).map(([k, v]) => <button key={k} type="button" className={'chip' + (draft.kind === k ? ' on' : '')} onClick={() => setDraft({ ...draft, kind: k })}>{v.icon} {w(v.ar)}</button>)}</div></div>
          <div className="field"><label htmlFor="cn">{w('اسم الجهاز')}</label><input id="cn" className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
          <div className="field"><span className="lbl">{w('الستيشن')}</span>
            <div className="chips">{Object.entries(STATIONS).map(([k, v]) => <button key={k} type="button" className={'chip' + (draft.station === k ? ' on' : '')} onClick={() => setDraft({ ...draft, station: k })}>{w(v)}</button>)}</div></div>
          <div className="field"><label htmlFor="cl">{w('وين مكانه؟')}</label><input id="cl" className="input" value={draft.location} placeholder={w('مثل: جنب الجريل يمين')} onChange={(e) => setDraft({ ...draft, location: e.target.value })} /></div>
          <label className="btn" style={{ position: 'relative' }}>
            <input type="file" accept="image/*" capture="environment" style={{ position: 'absolute', inset: 0, opacity: 0 }} onChange={(e) => { shootPlate(e.target.files[0]); e.target.value = '' }} />
            {busy === 'plate' ? <span className="spinner" /> : <Icon name="camera" size={16} />} {w('صوّر لوحة السيريال (لو فيه)')}
          </label>
          {(draft.brand || draft.serial) && <div className="sub ltr">{[draft.brand, draft.model, draft.serial && 'S/N ' + draft.serial].filter(Boolean).join(' · ')}</div>}
          {err && <div className="error">{err}</div>}
          <div className="row" style={{ gap: 8 }}>
            <button className="btn primary" style={{ flex: 1, minHeight: 52, fontSize: 17 }} disabled={!!busy} onClick={add}>{busy === 'save' ? <span className="spinner" /> : null} {w(draft.id ? 'احفظ التعديل' : 'أضف')}</button>
            <button className="btn" disabled={!!busy} onClick={() => { setDraft(null); setErr('') }}>{w('إلغاء')}</button>
            {draft.id && <button className="btn" style={{ color: 'var(--red, #b3261e)' }} disabled={!!busy} onClick={remove}>{busy === 'del' ? <span className="spinner" /> : null} {w('احذف')}</button>}
          </div>
        </div>
      )}

      <div className="card">
        <div style={{ fontWeight: 600 }}>{w('اللي انصوّر في الفرع')} ({rows.length})</div>
        <div className="sub" style={{ marginBottom: 8 }}>{w('شوف قبل لا تصوّر — لا تكرر نفس الجهاز')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
          {rows.map((r) => (
            <div key={r.id} style={{ border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden', position: 'relative' }}>
              {r.unit?.code && <Link to={'/equipment/u/' + r.unit.code} aria-label={w('بلّغ عن مشكلة')} style={{ position: 'absolute', inset: 0, zIndex: 1 }} />}
              {thumbs[r.photo_path] ? <img src={thumbs[r.photo_path]} alt="" style={{ width: '100%', height: 96, objectFit: 'cover', display: 'block' }} /> : <div style={{ height: 96 }} />}
              <div style={{ padding: 6, fontSize: 12 }}>{KINDS[r.kind]?.icon} {r.name || w(kindName(r.kind))}<div className="sub" style={{ fontSize: 11 }}>{r.location_note || w(STATIONS[r.station] || '') || ''}</div>
                {r.unit?.code && <div style={{ fontSize: 11, fontWeight: 700, marginTop: 2 }}><span className="ltr">{r.unit.code}</span> · {w('بلّغ عن مشكلة')} ›</div>}
                {editable(r) && <button type="button" className="btn" style={{ marginTop: 6, width: '100%', minHeight: 34, fontSize: 13 }} disabled={!!busy || draft?.id === r.id} onClick={() => startEdit(r)}>✏️ {w('تعديل')}</button>}</div>
            </div>))}
        </div>
      </div>
    </div>
  )
}

// ---------- owners: review the census ----------
export function CensusReview() {
  const branches = useBranches()
  const [rows, setRows] = useState(null)
  const [units, setUnits] = useState([])
  const [branch, setBranch] = useState('')
  const [f, setF] = useState('pending')
  const [edit, setEdit] = useState({})
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const [made, setMade] = useState([])
  const load = useCallback(() => {
    let q = supabase.from('equipment_census').select('*, who:employees!equipment_census_employee_id_fkey(full_name), unit:equipment(code)').order('created_at', { ascending: false }).limit(500)
    if (f === 'pending') q = q.eq('status', 'pending')
    q.then(({ data }) => setRows(data || []))
    supabase.from('equipment').select('id,code,kind,name,branch_id').eq('active', true).order('code').then(({ data }) => setUnits(data || []))
  }, [f])
  useEffect(() => { load() }, [load])
  const list = (rows || []).filter((r) => !branch || r.branch_id === branch)
  const thumbs = useSigned(list.flatMap((r) => [r.photo_path, r.plate_path]))
  const counts = {}; (rows || []).forEach((r) => { if (r.status === 'pending') counts[r.branch_id] = (counts[r.branch_id] || 0) + 1 })
  const val = (r, k) => (edit[r.id]?.[k] ?? r[k] ?? '')
  const setE = (id, k, v) => setEdit((x) => ({ ...x, [id]: { ...(x[id] || {}), [k]: v } }))

  const act = async (r, action) => {
    setErr(''); setBusy(r.id)
    const { data, error } = await supabase.rpc('census_review', { p_id: r.id, p_action: action, p_equipment: action === 'duplicate' ? (val(r, 'dup') || null) : null,
      p_note: null, p_kind: val(r, 'kind') || null, p_name: val(r, 'name') || null, p_station: val(r, 'station') || null })
    setBusy('')
    if (error) { setErr(errMsg(error)); return }
    if (action === 'approve' && data) setMade((m) => [...m, data])
    load()
  }
  const approveAll = async () => {
    if (!window.confirm(`اعتماد ${list.filter((r) => r.status === 'pending').length} جهاز؟ تأكد إن ما فيه تكرار أول.`)) return
    for (const r of list.filter((x) => x.status === 'pending')) await act(r, 'approve')
  }
  const printMade = async () => { const us = (await supabase.from('equipment').select('*').in('id', made)).data || []; await printStickers(us, branches) }
  const ST = { pending: ['يستنى المراجعة', 'amber'], approved: ['انضاف', 'ok'], duplicate: ['مكرر', 'gray'], rejected: ['مرفوض', 'gray'] }

  return (
    <div>
      <div className="page-head"><div><h1>المعدات والأعطال</h1><div className="sub">اللي صوّروه الموظفين: اعتمده (يصير جهاز برقم وستيكر)، أو علّمه مكرر، أو ارفضه</div></div>
        {made.length > 0 && <button className="btn primary" onClick={printMade}><Icon name="download" size={16} /> اطبع ستيكرات اللي اعتمدتها ({made.length})</button>}</div>
      <Tabs on="census" />
      <div className="row" style={{ flexWrap: 'wrap', marginBottom: 12, gap: 8 }}>
        <div className="chips">{[['pending', 'تستنى المراجعة'], ['all', 'الكل']].map(([k, t]) => <button key={k} className={'chip' + (f === k ? ' on' : '')} onClick={() => setF(k)}>{t}</button>)}</div>
        <select className="input" style={{ maxWidth: 220, height: 42 }} value={branch} onChange={(e) => setBranch(e.target.value)}>
          <option value="">كل الفروع</option>{Object.values(branches).map((b) => <option key={b.id} value={b.id}>{b.name}{counts[b.id] ? ` (${counts[b.id]})` : ''}</option>)}</select>
        {branch && list.some((r) => r.status === 'pending') && <button className="btn" onClick={approveAll}>اعتماد كل اللي في الفرع</button>}
      </div>
      {err && <div className="error" style={{ marginBottom: 8 }}>{err}</div>}
      {rows === null ? <div className="card empty">…</div> : list.length === 0 ? <div className="card empty">ما فيه شي يستنى المراجعة. الموظفين يصوّرون من صفحة "حصر المعدات" في حسابهم.</div> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
          {list.map((r) => {
            const pend = r.status === 'pending'
            const same = units.filter((u) => u.branch_id === r.branch_id && u.kind === val(r, 'kind'))
            return (
              <div key={r.id} className="card" style={{ padding: 10 }}>
                <div className="row" style={{ gap: 6 }}>
                  {thumbs[r.photo_path] && <a href={thumbs[r.photo_path]} target="_blank" rel="noreferrer" style={{ flex: 1 }}><img src={thumbs[r.photo_path]} alt="" style={{ width: '100%', height: 150, objectFit: 'cover', borderRadius: 8 }} /></a>}
                  {thumbs[r.plate_path] && <a href={thumbs[r.plate_path]} target="_blank" rel="noreferrer" style={{ width: 90 }}><img src={thumbs[r.plate_path]} alt="" style={{ width: '100%', height: 150, objectFit: 'cover', borderRadius: 8 }} /></a>}
                </div>
                <div className="sub" style={{ margin: '6px 0' }}>{branches[r.branch_id]?.name} · {r.who?.full_name || '—'} · {fmtDate(r.created_at)} <span className={'pill ' + ST[r.status][1]}>{ST[r.status][0]}</span>{r.unit?.code ? <span className="ltr"> {r.unit.code}</span> : null}</div>
                {(r.brand || r.serial_no) && <div className="sub ltr">{[r.brand, r.model, r.serial_no && 'S/N ' + r.serial_no].filter(Boolean).join(' · ')}</div>}
                {r.location_note && <div className="sub">📍 {r.location_note}</div>}
                {pend ? (
                  <div className="form" style={{ gap: 6, marginTop: 6 }}>
                    <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <select className="input" style={{ height: 40 }} value={val(r, 'kind')} onChange={(e) => setE(r.id, 'kind', e.target.value)} aria-label="النوع">
                        {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v.icon} {v.ar}</option>)}</select>
                      <select className="input" style={{ height: 40 }} value={val(r, 'station')} onChange={(e) => setE(r.id, 'station', e.target.value)} aria-label="الستيشن">
                        <option value="">ستيشن —</option>{Object.entries(STATIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                    </div>
                    <input className="input" style={{ height: 40 }} value={val(r, 'name')} onChange={(e) => setE(r.id, 'name', e.target.value)} aria-label="الاسم" placeholder="الاسم" />
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn primary" disabled={busy === r.id} onClick={() => act(r, 'approve')}>✓ اعتماد</button>
                      <select className="input" style={{ height: 40, flex: 1, minWidth: 120 }} value={val(r, 'dup')} onChange={(e) => setE(r.id, 'dup', e.target.value)} aria-label="مكرر من">
                        <option value="">مكرر من…</option>{same.map((u) => <option key={u.id} value={u.id}>{u.code}{u.name ? ' · ' + u.name : ''}</option>)}</select>
                      <button className="btn" disabled={busy === r.id || !val(r, 'dup')} onClick={() => act(r, 'duplicate')}>مكرر</button>
                      <button className="btn" disabled={busy === r.id} onClick={() => act(r, 'reject')}>رفض</button>
                    </div>
                  </div>
                ) : <div style={{ marginTop: 4 }}>{KINDS[r.kind]?.icon} {r.name || kindName(r.kind)}</div>}
              </div>)
          })}
        </div>)}
    </div>
  )
}

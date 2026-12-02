import { useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { supabase, errMsg, todayKuwait } from '../lib/supabase'
import Icon from '../components/Icon.jsx'

// كروت الموظفين: pick employees, pick a design, print on A4 (card size 85.6 × 54 mm) or save as PDF from the print dialog.
// The QR opens a public check page that says if the card belongs to a current employee. Missing photos are flagged
// and the employees can be reminded to upload one.

const JOB_EN = { 'مساعد شيف': 'Commis Chef', 'شيف': 'Chef', 'كاشير': 'Cashier', 'سايق': 'Driver', 'تغليف': 'Packing', 'كول سنتر': 'Call Center',
  'إدارة': 'Management', 'المالك': 'Owner', 'مدير': 'Manager', 'مدير HR': 'HR Manager', 'مسؤل مخزن': 'Storekeeper', 'مدخل بيانات': 'Data Entry',
  'شيف حلواني': 'Pastry Chef', 'شيف سلطة': 'Salad Chef', 'Cleaner': 'Cleaner' }
const DESIGNS = [
  { id: 'green', name: 'أخضر طولي', portrait: true },
  { id: 'white', name: 'أبيض طولي', portrait: true },
  { id: 'classic', name: 'عرضي كلاسيك', portrait: false },
  { id: 'dark', name: 'عرضي غامق', portrait: false },
]
const addYear = (s) => `${Number(s.slice(0, 4)) + 1}${s.slice(4)}`
const fmt = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '')
const initials = (n) => (n || '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

export default function IdCards() {
  const [emps, setEmps] = useState([])
  const [branches, setBranches] = useState({})
  const [pics, setPics] = useState({})
  const [qrs, setQrs] = useState({})
  const [logo, setLogo] = useState(null)
  const [sel, setSel] = useState([])
  const [q, setQ] = useState('')
  const [branch, setBranch] = useState('')
  const [design, setDesign] = useState('green')
  const [valid, setValid] = useState(addYear(todayKuwait()))
  const [show, setShow] = useState({ ar: true, branch: true, civil: false, back: false })
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    supabase.from('employees').select('id, full_name, name_ar, name_en, job_title, branch_id, personal_pic_path, pending_pic_path, card_token, legacy_id, civil_id, user_id, app_role')
      .eq('active', true).order('full_name').then(({ data }) => setEmps((data || []).filter((e) => e.app_role !== 'admin')))
    supabase.from('branches').select('id, name, name_en').then(({ data }) => setBranches(Object.fromEntries((data || []).map((b) => [b.id, b]))))
    supabase.rpc('card_logo').then(({ data }) => setLogo(data || null))
  }, [])

  const chosen = useMemo(() => emps.filter((e) => sel.includes(e.id)), [emps, sel])
  // signed photo URLs + QR codes for the chosen people
  useEffect(() => {
    const need = chosen.filter((e) => e.personal_pic_path && !pics[e.id])
    if (need.length) supabase.storage.from('profile-pics').createSignedUrls(need.map((e) => e.personal_pic_path), 3600).then(({ data }) => {
      const m = {}; (data || []).forEach((d, i) => { if (d.signedUrl) m[need[i].id] = d.signedUrl }); setPics((p) => ({ ...p, ...m }))
    })
    const base = window.location.origin + import.meta.env.BASE_URL + 'verify/'
    chosen.filter((e) => !qrs[e.id] && e.card_token).forEach((e) =>
      QRCode.toDataURL(base + e.card_token, { margin: 0, width: 240, errorCorrectionLevel: 'M' }).then((u) => setQrs((x) => ({ ...x, [e.id]: u }))))
  }, [chosen]) // eslint-disable-line react-hooks/exhaustive-deps

  const list = emps.filter((e) => (!branch || e.branch_id === branch) && (!q || (e.full_name + ' ' + (e.name_ar || '')).toLowerCase().includes(q.toLowerCase())))
  const noPhoto = chosen.filter((e) => !e.personal_pic_path)
  const d = DESIGNS.find((x) => x.id === design)

  const remind = async () => {
    const { data, error } = await supabase.rpc('request_photos', { p_ids: noPhoto.map((e) => e.id) })
    setMsg(error ? { ok: false, t: errMsg(error) } : { ok: true, t: `وصل تنبيه لـ ${data} موظف يرفع صورته` + (data < noPhoto.length ? ` (الباقي ما فعّل حسابه أو صورته تنتظر الموافقة)` : '') })
  }
  const uploadLogo = (file) => {
    if (!file) return
    const img = new Image()
    img.onload = async () => {
      const s = Math.min(1, 400 / Math.max(img.width, img.height))
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      const url = c.toDataURL('image/png')
      const { error } = await supabase.rpc('set_card_logo', { p_logo: url })
      if (error) setMsg({ ok: false, t: errMsg(error) }); else setLogo(url)
    }
    img.src = URL.createObjectURL(file)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="page-head no-print"><h1>كروت الموظفين</h1>
        <button className="btn primary" disabled={!chosen.length} onClick={() => window.print()}><Icon name="download" size={16} /> طباعة / PDF ({chosen.length})</button></div>

      <div className="idc-layout no-print">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong>اختار الموظفين</strong>
          <div className="row" style={{ gap: 6 }}>
            <input className="input" placeholder="دوّر بالاسم" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input" style={{ width: 'auto' }} value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">كل الفروع</option>{Object.values(branches).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn" onClick={() => setSel([...new Set([...sel, ...list.map((e) => e.id)])])}>اختار الكل ({list.length})</button>
            <button className="btn" onClick={() => setSel([])}>إلغاء الاختيار</button>
          </div>
          <div className="list" style={{ maxHeight: 420, overflowY: 'auto' }}>
            {list.map((e) => (
              <label key={e.id} className="list-item" style={{ cursor: 'pointer' }}>
                <input type="checkbox" checked={sel.includes(e.id)} onChange={() => setSel((s) => s.includes(e.id) ? s.filter((x) => x !== e.id) : [...s, e.id])} />
                <span className="grow">{e.full_name}<div className="sub">{[e.job_title, branches[e.branch_id]?.name].filter(Boolean).join(' · ')}</div></span>
                {!e.personal_pic_path && <span className="pill amber">{e.pending_pic_path ? 'صورته تنتظر الموافقة' : 'بدون صورة'}</span>}
              </label>))}
          </div>
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong>الشكل</strong>
          <div className="idc-designs">
            {DESIGNS.map((x) => (
              <button key={x.id} className={'idc-design' + (design === x.id ? ' on' : '')} onClick={() => setDesign(x.id)}>
                <div className="idc-mini"><Card e={{ full_name: 'Ahmed Ali', name_ar: 'أحمد علي', job_title: 'شيف', card_token: 'x' }} design={x.id} logo={logo} valid={valid} show={show} branches={branches} /></div>
                <span>{x.name}</span>
              </button>))}
          </div>
          <div className="field"><label>صالح لغاية</label><input type="date" className="input" value={valid} onChange={(e) => setValid(e.target.value)} /></div>
          <div className="chips">
            {[['ar', 'الاسم العربي'], ['branch', 'الفرع'], ['civil', 'الرقم المدني'], ['back', 'طباعة الوجه الخلفي']].map(([k, l]) => (
              <button key={k} className={'chip' + (show[k] ? ' on' : '')} onClick={() => setShow({ ...show, [k]: !show[k] })}>{l}</button>))}
          </div>
          <label className="btn" style={{ cursor: 'pointer' }}><Icon name="camera" size={16} /> {logo ? 'غيّر اللوجو' : 'ارفع لوجو الشركة'}
            <input type="file" accept="image/*" hidden onChange={(e) => { uploadLogo(e.target.files?.[0]); e.target.value = '' }} /></label>
          {noPhoto.length > 0 && <div className="warn" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
            <strong>{noPhoto.length} من المختارين بدون صورة</strong>
            <span>{noPhoto.slice(0, 10).map((e) => e.full_name).join('، ')}{noPhoto.length > 10 ? '…' : ''}</span>
            <button className="btn" onClick={remind}>ابعت لهم تنبيه يرفعون صورتهم</button>
          </div>}
          {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
          <div className="sub">بالطباعة اختار ورق A4 و"الحجم الفعلي 100%" عشان الكرت يطلع بمقاس البطاقة. تقدر تحفظه PDF من نفس الشاشة.</div>
        </div>
      </div>

      {chosen.length > 0 && <div className="sub no-print">معاينة:</div>}
      <div className={'idc-sheet ' + (d.portrait ? 'portrait' : 'landscape')}>
        {chosen.map((e) => <Card key={e.id} e={e} design={design} logo={logo} pic={pics[e.id]} qr={qrs[e.id]} valid={valid} show={show} branches={branches} />)}
        {show.back && chosen.map((e) => <Back key={'b' + e.id} e={e} design={design} logo={logo} qr={qrs[e.id]} />)}
      </div>
    </div>)
}

function Logo({ logo, light }) {
  return logo ? <img src={logo} alt="" className="idc-logo" />
    : <div className="idc-logo-text" style={{ color: light ? '#fff' : '#1F6B45' }}>Lo<span>Carb</span></div>
}

function Card({ e, design, logo, pic, qr, valid, show, branches }) {
  const job = e.job_title || ''
  const b = branches?.[e.branch_id]
  const no = e.legacy_id ? 'LC-' + String(e.legacy_id).padStart(4, '0') : e.card_token ? 'LC-' + e.card_token.slice(0, 6).toUpperCase() : 'LC-0001'
  const photo = pic ? <img src={pic} alt="" className="idc-photo" /> : <div className="idc-photo idc-nophoto">{initials(e.name_en || e.full_name)}</div>
  const name = e.name_en || e.full_name
  return (
    <div className={'idc-card idc-' + design}>
      <div className="idc-band"><Logo logo={logo} light={design !== 'white'} /></div>
      <div className="idc-body">
        {photo}
        <div className="idc-info">
          <div className="idc-name">{name}</div>
          {show.ar && e.name_ar && <div className="idc-name-ar">{e.name_ar}</div>}
          <div className="idc-job">{JOB_EN[job] || job}{JOB_EN[job] && JOB_EN[job] !== job ? <span> · {job}</span> : null}</div>
          {show.branch && b && <div className="idc-line">{b.name_en || b.name}</div>}
          <div className="idc-line">ID <b>{no}</b></div>
          {show.civil && e.civil_id && <div className="idc-line">Civil ID {e.civil_id}</div>}
          <div className="idc-line">Valid till {fmt(valid)}</div>
        </div>
        {qr ? <img src={qr} alt="" className="idc-qr" /> : <div className="idc-qr" />}
      </div>
      <div className="idc-foot">LoCarb Kuwait · Staff</div>
    </div>)
}

function Back({ e, design, logo, qr }) {
  return (
    <div className={'idc-card idc-back idc-' + design}>
      <div className="idc-band"><Logo logo={logo} light={design !== 'white'} /></div>
      <div className="idc-back-body">
        <p>This card is the property of LoCarb Kuwait and must be shown on request. If found, please return it to any LoCarb branch.</p>
        <p dir="rtl">هذه البطاقة ملك لشركة لوكارب ويجب إبرازها عند الطلب. في حال العثور عليها يرجى تسليمها لأقرب فرع.</p>
        {qr && <img src={qr} alt="" className="idc-qr" />}
        <div className="idc-line">{e.full_name}</div>
      </div>
    </div>)
}

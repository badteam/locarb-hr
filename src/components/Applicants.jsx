import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import Icon from './Icon.jsx'

// المتقدمين من برّا: people outside LoCarb who sent a CV (by email, or the form on locarbkw.com/links), with who fits which job. HR only (RPC applicants_list).
// HR can also upload many CVs at once (from an agent or WhatsApp): each file goes to apply-job with staff=1 and the HR login,
// skips the website's daily limits, and is read by the AI like a website CV (source 'hr_upload').
const VERDICT = { fit: ['ينفع', 'ok'], maybe: ['يمكن', 'gray'], no: ['ما ينفع', 'red'] }
const STATUS = { new: 'جديد', contacted: 'تواصلنا', interview: 'مقابلة', hired: 'توظف', rejected: 'مرفوض' }

export default function Applicants() {
  const [rows, setRows] = useState(null)
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null)
  const [msg, setMsg] = useState(null)
  const [pins, setPins] = useState({})
  const [pinEdit, setPinEdit] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('applicants_list')
    if (error) setMsg({ ok: false, t: errMsg(error) })
    setRows(data || [])
    // pins with a reminder day (shared table pins, kind 'applicant'); a missing table must not hide the list
    const { data: p } = await supabase.rpc('pins_list', { p_kind: 'applicant' })
    setPins(Object.fromEntries((p || []).map((x) => [x.ref_id, x])))
  }, [])

  const savePin = async (r) => {
    const { data, error } = await supabase.rpc('pin_set', { p_kind: 'applicant', p_ref: r.id, p_remind_on: pinEdit.day || null, p_note: pinEdit.note || null })
    if (error) return setMsg({ ok: false, t: errMsg(error) })
    if (!data?.ok) return setMsg({ ok: false, t: data?.code === 'past_day' ? 'اختار يوم اليوم أو بعده' : 'ما قدرنا نثبّت' })
    setPinEdit(null); setMsg({ ok: true, t: pinEdit.day ? 'تم التثبيت، والتذكير يوصل فريق التوظيف الساعة 10 الصبح بهذاك اليوم.' : 'تم التثبيت.' }); load()
  }
  const clearPin = async (r) => {
    const { error } = await supabase.rpc('pin_clear', { p_kind: 'applicant', p_ref: r.id })
    if (error) setMsg({ ok: false, t: errMsg(error) }); else load()
  }
  useEffect(() => { load() }, [load])

  // website applications keep the CV in the private bucket job-cvs; HR opens it with a 10-minute link
  const openCv = async (r) => {
    const { data, error } = await supabase.storage.from('job-cvs').createSignedUrl(r.cv_path, 600)
    if (error || !data?.signedUrl) setMsg({ ok: false, t: 'ما قدرنا نفتح الملف' })
    else window.open(data.signedUrl, '_blank')
  }

  const setStatus = async (r, status) => {
    const { error } = await supabase.rpc('set_applicant_status', { p_id: r.id, p_status: status, p_notes: null })
    if (error) setMsg({ ok: false, t: errMsg(error) }); else load()
  }

  // bulk upload: one file at a time, so one bad file does not stop the rest
  const [up, setUp] = useState(null)
  const uploadMany = async (files) => {
    const all = Array.from(files || []).slice(0, 50)
    if (!all.length) return
    const { data: { session } } = await supabase.auth.getSession()
    const done = { ok: 0, dup: 0, bad: [] }
    for (let i = 0; i < all.length; i++) {
      const f = all[i]
      setUp({ at: i + 1, of: all.length })
      if (f.size > 5 * 1024 * 1024) { done.bad.push(f.name + ' (أكبر من 5 ميغا)'); continue }
      const fd = new FormData(); fd.set('cv', f); fd.set('staff', '1')
      try {
        const r = await fetch(import.meta.env.VITE_SUPABASE_URL + '/functions/v1/apply-job', {
          method: 'POST', headers: { apikey: import.meta.env.VITE_SUPABASE_KEY, Authorization: 'Bearer ' + session?.access_token }, body: fd })
        const d = await r.json().catch(() => ({}))
        if (d.ok) done.ok++
        else if (d.code === 'duplicate') done.dup++
        else done.bad.push(f.name + (d.code === 'bad_file' ? ' (نوع الملف مو مدعوم)' : d.code === 'not_allowed' ? ' (ما عندك صلاحية)' : ''))
      } catch { done.bad.push(f.name + ' (النت)') }
    }
    setUp(null)
    setMsg({ ok: !done.bad.length, t: `انرفعت ${done.ok} سيرة، والذكاء الاصطناعي يقراها الحين.` + (done.dup ? ` ${done.dup} كانت موجودة من قبل.` : '') + (done.bad.length ? ` ما انرفع: ${done.bad.join('، ')}` : '') })
    load()
  }

  // newest first (Badr, 2026-12-14): website, email and team uploads in one list
  const when = (r) => new Date(r.applied_at || r.created_at || 0).getTime()
  // pinned first (nearest reminder day first), then newest first
  const pinKey = (r) => (pins[r.id] ? (pins[r.id].remind_on || '9999-12-31') : null)
  const list = (rows || []).filter((r) => filter === 'all' || (filter === 'pinned' ? pins[r.id] : r.verdict === filter))
    .sort((a, b) => {
      const pa = pinKey(a), pb = pinKey(b)
      if (pa && pb && pa !== pb) return pa < pb ? -1 : 1
      if (!!pa !== !!pb) return pa ? -1 : 1
      return when(b) - when(a)
    })
  const count = (v) => (rows || []).filter((r) => r.verdict === v).length
  const day = (d) => (d ? new Date(d).toLocaleDateString('ar-KW', { numberingSystem: 'latn' }) : '')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">ينفع</div><strong style={{ fontSize: 24 }}>{count('fit')}</strong></div>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">يمكن</div><strong style={{ fontSize: 24 }}>{count('maybe')}</strong></div>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">ما ينفع</div><strong style={{ fontSize: 24 }}>{count('no')}</strong></div>
      </div>
      <div className="chips">
        {[['all', 'الكل'], ['pinned', '📌 المثبّتين'], ['fit', 'ينفع'], ['maybe', 'يمكن'], ['no', 'ما ينفع']].map(([k, t]) =>
          <button key={k} className={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{t}</button>)}
      </div>
      <label className="btn primary" style={{ justifyContent: 'center', cursor: up ? 'wait' : 'pointer' }}>
        <Icon name="doc" size={16} /> {up ? `يرفع ${up.at} من ${up.of}…` : 'ارفع سير ذاتية (أكثر من وحدة)'}
        <input type="file" multiple hidden disabled={!!up} accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png,image/webp"
          onChange={(e) => { uploadMany(e.target.files); e.target.value = '' }} />
      </label>
      <div className="sub">للسير اللي توصلكم من مكاتب التوظيف أو على الواتساب. لحد 50 ملف مرة وحدة، كل ملف لحد 5 ميغا.</div>
      {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
      {rows === null && <div className="sub">جاري التحميل…</div>}

      <div className="card list" style={{ padding: '4px 14px' }}>
        {rows && list.length === 0 && <div className="empty">ما فيه متقدمين.</div>}
        {list.map((r) => {
          const isOpen = open === r.id
          const [vt, vc] = VERDICT[r.verdict] || VERDICT.maybe
          return (
            <div key={r.id} className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <button className="row" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'start', width: '100%' }} onClick={() => setOpen(isOpen ? null : r.id)}>
                <span className="grow"><strong className="ltr">{r.full_name}</strong>
                  <div className="sub">قدّم على: {r.applied_role || '—'}{r.applied_at ? ' · ' + day(r.applied_at) : ''}</div>
                  {r.best_role_ar && <div className="sub">يناسب: <b>{r.best_role_ar}</b>{r.years_experience ? ` · خبرة ${r.years_experience} سنة` : ''}</div>}</span>
                <span style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-end' }}>
                  <span className={'pill ' + vc}>{vt}{r.score != null ? ` ${r.score}/10` : ''}</span>
                  <span className="pill blue">{STATUS[r.status] || r.status}</span>
                  {r.source === 'website' && <span className="pill gray">من الموقع</span>}
                  {r.source === 'hr_upload' && <span className="pill gray">رفعها الفريق</span>}
                  {pins[r.id] && <span className="pill amber">📌 {pins[r.id].remind_on ? day(pins[r.id].remind_on) : 'مثبّت'}</span>}
                </span>
              </button>
              {isOpen && (
                <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6, background: '#FAFBF8' }}>
                  {r.ai_status === 'pending' && <div className="sub">جاري قراءة السيرة الذاتية…</div>}
                  {r.summary_ar && <div>{r.summary_ar}</div>}
                  {r.message && <div><strong style={{ fontSize: 13 }}>كتب عن نفسه</strong><div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{r.message}</div></div>}
                  {r.strengths?.length > 0 && <div><strong style={{ fontSize: 13 }}>نقاط القوة</strong>{r.strengths.map((x, i) => <div key={i} className="sub">✓ {x}</div>)}</div>}
                  {r.concerns?.length > 0 && <div><strong style={{ fontSize: 13 }}>انتبه</strong>{r.concerns.map((x, i) => <div key={i} className="sub">⚠ {x}</div>)}</div>}
                  <div className="sub ltr" style={{ textAlign: 'start' }}>{[r.phone, r.email, r.location].filter(Boolean).join(' · ')}</div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {r.phone && <a className="btn" href={'https://wa.me/' + (r.phone.replace(/\D/g, '').length === 8 ? '965' : '') + r.phone.replace(/\D/g, '')} target="_blank" rel="noreferrer">واتساب</a>}
                    {r.cv_path && <button className="btn" onClick={() => openCv(r)}><Icon name="doc" size={16} /> السيرة الذاتية</button>}
                    {r.source_link?.startsWith('https://') && <a className="btn" href={r.source_link} target="_blank" rel="noreferrer"><Icon name="doc" size={16} /> الإيميل والملف</a>}
                    <select className="input" style={{ width: 'auto' }} value={r.status} onChange={(e) => setStatus(r, e.target.value)}>
                      {Object.entries(STATUS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
                    </select>
                  </div>
                  <div className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {pins[r.id] && pinEdit?.id !== r.id && <>
                      <div><strong style={{ fontSize: 13 }}>📌 مثبّت</strong>{pins[r.id].remind_on && <span className="sub"> · التذكير {day(pins[r.id].remind_on)}{pins[r.id].reminded_at ? ' (وصل)' : ''}</span>}</div>
                      {pins[r.id].note && <div className="sub">{pins[r.id].note}</div>}
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn" onClick={() => setPinEdit({ id: r.id, day: pins[r.id].remind_on || '', note: pins[r.id].note || '' })}>عدّل</button>
                        <button className="btn" onClick={() => clearPin(r)}>شيل التثبيت</button>
                      </div></>}
                    {!pins[r.id] && pinEdit?.id !== r.id && <button className="btn" onClick={() => setPinEdit({ id: r.id, day: '', note: '' })}>📌 ثبّت مع تذكير</button>}
                    {pinEdit?.id === r.id && <>
                      <label className="sub">يوم التذكير (اختياري)</label>
                      <input className="input" type="date" value={pinEdit.day} onChange={(e) => setPinEdit({ ...pinEdit, day: e.target.value })} />
                      <input className="input" maxLength={200} placeholder="ملاحظة، مثلاً: نكلمه بعد ما يخلص عقده" value={pinEdit.note} onChange={(e) => setPinEdit({ ...pinEdit, note: e.target.value })} />
                      <div className="sub">التذكير يوصل كل فريق التوظيف بالبوابة والجوال، باسمه ووظيفته بس. لا تكتب رقم مدني أو جواز.</div>
                      <div className="row" style={{ gap: 6 }}>
                        <button className="btn primary" onClick={() => savePin(r)}>حفظ</button>
                        <button className="btn" onClick={() => setPinEdit(null)}>إلغاء</button>
                      </div></>}
                  </div>
                  {r.source === 'email' && <div className="sub">الملف في إيميل لوكارب (locarbkw@gmail.com). لازم تكون داخل عليه عشان يفتح.</div>}
                </div>)}
            </div>)
        })}
      </div>
    </div>)
}

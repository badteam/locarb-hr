import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import Icon from './Icon.jsx'

// المتقدمين من برّا: people outside LoCarb who sent a CV (by email, or the form on locarbkw.com/links), with who fits which job. HR only (RPC applicants_list).
const VERDICT = { fit: ['ينفع', 'ok'], maybe: ['يمكن', 'gray'], no: ['ما ينفع', 'red'] }
const STATUS = { new: 'جديد', contacted: 'تواصلنا', interview: 'مقابلة', hired: 'توظف', rejected: 'مرفوض' }

export default function Applicants() {
  const [rows, setRows] = useState(null)
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null)
  const [msg, setMsg] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('applicants_list')
    if (error) setMsg({ ok: false, t: errMsg(error) })
    setRows(data || [])
  }, [])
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

  const list = (rows || []).filter((r) => filter === 'all' || r.verdict === filter)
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
        {[['all', 'الكل'], ['fit', 'ينفع'], ['maybe', 'يمكن'], ['no', 'ما ينفع']].map(([k, t]) =>
          <button key={k} className={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{t}</button>)}
      </div>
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
                  {r.source !== 'website' && <div className="sub">الملف في إيميل لوكارب (locarbkw@gmail.com). لازم تكون داخل عليه عشان يفتح.</div>}
                </div>)}
            </div>)
        })}
      </div>
    </div>)
}

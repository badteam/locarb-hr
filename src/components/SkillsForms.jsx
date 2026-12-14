import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useAccess } from '../lib/access.jsx'
import Icon from './Icon.jsx'

// HR tab on the CVs page: who has a skills picture (CV or the short form), who was sent the form, and the send button.
// Sending puts a card on the employee's home page + a notification in his language. Nothing goes out without HR pressing.
const GOAL = { master: 'يتقن شغله الحالي', lead: 'يبي يصير مشرف', new_section: 'يتعلم قسم جديد', other_dept: 'ينتقل لقسم ثاني' }

export default function SkillsForms({ branches }) {
  const { access } = useAccess()
  const [rows, setRows] = useState(null)
  const [view, setView] = useState('todo')
  const [open, setOpen] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('skills_overview')
    if (error) setMsg({ ok: false, t: errMsg(error) })
    setRows(data || [])
  }, [])
  useEffect(() => { load() }, [load])

  const all = rows || []
  const filled = all.filter((r) => r.source === 'form')
  const cv = all.filter((r) => r.source === 'cv')
  const waiting = all.filter((r) => !r.source && r.requested_at)
  const todo = all.filter((r) => !r.source && !r.requested_at)
  const shown = { todo, waiting, filled }[view] || []

  const send = async (ids, label) => {
    if (!ids.length) return
    if (!window.confirm(`أكيد ترسل نموذج المهارات لـ ${label}؟ بيطلع لهم كرت في الصفحة الرئيسية وتنبيه بلغتهم.`)) return
    setBusy('send')
    const { data, error } = await supabase.rpc('request_skills_form', { p_ids: ids })
    setBusy('')
    setMsg(error ? { ok: false, t: errMsg(error) } : { ok: true, t: `انرسل النموذج لـ ${data} موظف` }); load()
  }
  const me = access?.employee?.id

  return (
    <>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">عنده CV</div><strong style={{ fontSize: 22 }}>{cv.length}</strong></div>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">عبّى النموذج</div><strong style={{ fontSize: 22 }}>{filled.length}</strong></div>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">انرسل له</div><strong style={{ fontSize: 22 }}>{waiting.length}</strong></div>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">ما عندنا شي</div><strong style={{ fontSize: 22 }}>{todo.length}</strong></div>
      </div>
      <div className="notice">نموذج قصير بلغة الموظف (٩ أسئلة بالضغط، دقيقتين) للي ما عندهم CV، يشمل السواقين والكاشير. الإجابات كلام الموظف نفسه وغير موثّقة: تأكد منها بمقابلة قبل أي ترقية.</div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {me && <button className="btn" disabled={!!busy} onClick={() => send([me], 'نفسك (تجربة)')}><Icon name="user" size={16} /> جرّبه على نفسي</button>}
        {todo.length > 0 && <button className="btn primary" disabled={!!busy} onClick={() => send(todo.filter((r) => r.has_login).map((r) => r.employee_id), `${todo.filter((r) => r.has_login).length} موظف`)}><Icon name="bell" size={16} /> أرسله لكل اللي ما عندنا عنهم شي ({todo.filter((r) => r.has_login).length})</button>}
      </div>
      {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
      <div className="seg">
        <a href="#t" className={view === 'todo' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setView('todo') }}>ما انرسل لهم ({todo.length})</a>
        <a href="#w" className={view === 'waiting' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setView('waiting') }}>انرسل وما عبّوا ({waiting.length})</a>
        <a href="#f" className={view === 'filled' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setView('filled') }}>عبّوه ({filled.length})</a>
      </div>
      {rows === null && <div className="sub">جاري التحميل…</div>}
      <div className="card list" style={{ padding: '4px 14px' }}>
        {rows && shown.length === 0 && <div className="empty">ما فيه أحد هنا.</div>}
        {shown.map((r) => {
          const s = r.summary || {}
          const isOpen = open === r.employee_id
          return (
            <div key={r.employee_id} className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <button className="row" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'start', width: '100%' }} onClick={() => setOpen(isOpen ? null : r.employee_id)}>
                <span className="grow"><strong>{r.full_name}</strong>
                  <div className="sub">{[r.job_title, branches?.[r.branch_id], r.is_driver ? 'سايق' : null].filter(Boolean).join(' · ')}{!r.has_login ? ' · ما فعّل حسابه' : ''}{r.requested_at && !r.submitted_at ? ' · انرسل ' + new Date(r.requested_at).toLocaleDateString('ar-KW', { numberingSystem: 'latn' }) : ''}</div>
                  {s.fits_ar && <div className="sub">اقتراح آلي: <b>{s.fits_ar}</b></div>}</span>
                {s.goal && <span className={'pill ' + (s.goal === 'lead' ? 'ok' : 'gray')}>{GOAL[s.goal]}</span>}
              </button>
              {isOpen && r.source === 'form' && (
                <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6, background: '#FAFBF8' }}>
                  <div>{s.summary_ar}</div>
                  {s.promotion_note_ar && <div className="notice">{s.promotion_note_ar}</div>}
                  {s.skills?.length > 0 && <div className="chips">{s.skills.map((k) => <span key={k} className="pill blue">{k}</span>)}</div>}
                  {s.languages?.length > 0 && <div className="sub">لغات: {s.languages.join('، ')}</div>}
                  {s.education && <div className="sub">تعليم: {s.education}</div>}
                  {s.certificates?.length > 0 && <div className="sub">شهادات: {s.certificates.join('، ')}</div>}
                  {s.note && <div className="sub" dir="auto">ملاحظته: «{s.note}»</div>}
                </div>)}
              {isOpen && view === 'todo' && r.has_login && (
                <button className="btn" disabled={!!busy} onClick={() => send([r.employee_id], r.full_name)}>أرسله له بس</button>)}
            </div>)
        })}
      </div>
    </>)
}

import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import Icon from '../components/Icon.jsx'
import Applicants from '../components/Applicants.jsx'
import SkillsForms from '../components/SkillsForms.jsx'
import Pager from '../components/Pager.jsx'
import { useClientPaged } from '../lib/usePaged'

// السير الذاتية: who was asked for a CV, who sent it, and what AI read from it (experience, skills, best-fit role, promotion note).
export default function Cvs() {
  const [rows, setRows] = useState(null)
  const [branches, setBranches] = useState({})
  const [tab, setTab] = useState('sent')
  const [open, setOpen] = useState(null)
  const [msg, setMsg] = useState(null)
  const [excluded, setExcluded] = useState([])
  const [newTitle, setNewTitle] = useState('')
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('cv_overview')
    if (error) setMsg({ ok: false, t: errMsg(error) })
    setRows(data || [])
  }, [])
  useEffect(() => {
    load()
    supabase.from('branches').select('id,name').then(({ data }) => setBranches(Object.fromEntries((data || []).map((b) => [b.id, b.name]))))
    supabase.rpc('cv_settings').then(({ data }) => setExcluded(data?.excluded || []))
  }, [load])

  // CVs that failed to read (e.g. the reader was down) are read again once, by themselves, when HR opens this page
  useEffect(() => {
    if (!rows) return
    let done = {}
    try { done = JSON.parse(sessionStorage.getItem('cv_retry') || '{}') } catch { /* ignore */ }
    const todo = rows.filter((r) => r.cv_id && r.status === 'failed' && !done[r.cv_id])
    if (!todo.length) return
    todo.forEach((r) => { done[r.cv_id] = 1 })
    try { sessionStorage.setItem('cv_retry', JSON.stringify(done)) } catch { /* ignore */ }
    ;(async () => {
      for (const r of todo) await supabase.functions.invoke('read-cv', { body: { cv_id: r.cv_id } }).catch(() => null)
      load()
    })()
  }, [rows, load])

  const sent = (rows || []).filter((r) => r.cv_id)
  const missing = (rows || []).filter((r) => !r.cv_id && r.needed)
  const shown = tab === 'sent' ? sent : missing
  const pg = useClientPaged(shown, { resetKey: tab })

  const remind = async () => {
    const ids = missing.filter((r) => r.has_login && (!r.requested_at || Date.now() - new Date(r.requested_at) > 2 * 864e5)).map((r) => r.employee_id)
    setBusy('remind')
    const { data, error } = await supabase.rpc('request_cvs', { p_ids: ids })
    setBusy('')
    setMsg(error ? { ok: false, t: errMsg(error) } : { ok: true, t: `وصل تذكير لـ ${data} موظف (اللي انذكّروا آخر يومين ما انعاد لهم)` }); load()
  }
  const openFile = async (r) => {
    const { data } = await supabase.storage.from('employee-docs').createSignedUrl(r.file_path, 600)
    if (data?.signedUrl) window.open(data.signedUrl, '_blank')
  }
  const reread = async (r) => {
    setBusy(r.cv_id)
    const { data } = await supabase.functions.invoke('read-cv', { body: { cv_id: r.cv_id } })
    setBusy('')
    if (!data?.ok) setMsg({ ok: false, t: 'ما قدر يقرأه: ' + (data?.error || '') }); load()
  }
  const saveExcluded = async (list) => {
    const { error } = await supabase.rpc('set_cv_excluded_titles', { p_titles: list })
    if (error) setMsg({ ok: false, t: errMsg(error) }); else { setExcluded(list); load() }
  }

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="page-head"><h1>السير الذاتية (CV)</h1></div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">رفعوا</div><strong style={{ fontSize: 24 }}>{sent.length}</strong></div>
        <div className="card stat" style={{ textAlign: 'center' }}><div className="label">ما رفعوا</div><strong style={{ fontSize: 24 }}>{missing.length}</strong></div>
      </div>
      <div className="seg">
        <a href="#s" className={tab === 'sent' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('sent') }}>اللي رفعوا ({sent.length})</a>
        <a href="#m" className={tab === 'missing' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('missing') }}>اللي ما رفعوا ({missing.length})</a>
        <a href="#k" className={tab === 'skills' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('skills') }}>نموذج المهارات</a>
        <a href="#o" className={tab === 'out' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('out') }}>المتقدمين من برّا</a>
      </div>
      {tab === 'out' ? <Applicants /> : tab === 'skills' ? <SkillsForms branches={branches} /> : <>
      {tab === 'missing' && missing.length > 0 && <button className="btn primary" disabled={busy === 'remind'} onClick={remind}><Icon name="bell" size={16} /> ذكّرهم كلهم</button>}
      {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
      {rows === null && <div className="sub">جاري التحميل…</div>}

      <div className="card list" style={{ padding: '4px 14px' }}>
        {rows && shown.length === 0 && <div className="empty">{tab === 'sent' ? 'ما أحد رفع للحين.' : 'الكل رفع ✓'}</div>}
        {pg.rows.map((r) => {
          const s = r.summary || {}
          const isOpen = open === r.employee_id
          return (
            <div key={r.employee_id} className="list-item" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
              <button className="row" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'start', width: '100%' }} onClick={() => setOpen(isOpen ? null : r.employee_id)}>
                <span className="grow"><strong>{r.full_name}</strong>
                  <div className="sub">{[r.job_title, branches[r.branch_id]].filter(Boolean).join(' · ')}{!r.cv_id && !r.has_login ? ' · ما فعّل حسابه' : ''}{!r.cv_id && r.requested_at ? ' · انذكّر ' + new Date(r.requested_at).toLocaleDateString('ar-KW', { numberingSystem: 'latn' }) : ''}</div>
                  {r.cv_id && s.fits_ar && <div className="sub">يناسب: <b>{s.fits_ar}</b>{s.years_experience ? ` · خبرة ${s.years_experience} سنة` : ''}</div>}</span>
                {r.cv_id && <span className={'pill ' + (r.status === 'read' ? 'ok' : r.status === 'failed' ? 'red' : 'gray')}>{r.status === 'read' ? 'انقرأ' : r.status === 'failed' ? 'ما انقرأ' : 'يتقرأ…'}</span>}
              </button>
              {isOpen && r.cv_id && (
                <div className="card" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6, background: '#FAFBF8' }}>
                  {s.summary_ar && <div>{s.summary_ar}</div>}
                  {s.promotion_note_ar && <div className={s.flagged ? 'error' : 'notice'}>{s.promotion_note_ar}</div>}
                  {(s.kitchen_years || s.years_experience) ? <div className="sub">خبرة: {s.years_experience || 0} سنة{s.kitchen_years ? ` (منها ${s.kitchen_years} بالمطابخ)` : ''}</div> : null}
                  {s.jobs?.length > 0 && <div><strong style={{ fontSize: 13 }}>الشغل السابق</strong>
                    {s.jobs.map((j, i) => <div key={i} className="sub ltr" style={{ textAlign: 'start' }}>{[j.title, j.place, j.country].filter(Boolean).join(' · ')} {j.from || j.to ? `(${j.from || '?'} – ${j.to || '?'})` : ''}</div>)}</div>}
                  {s.skills?.length > 0 && <div className="chips">{s.skills.map((k) => <span key={k} className="pill blue">{k}</span>)}</div>}
                  {s.cuisines?.length > 0 && <div className="sub">مطابخ: {s.cuisines.join('، ')}</div>}
                  {s.languages?.length > 0 && <div className="sub">لغات: {s.languages.join('، ')}</div>}
                  {s.education && <div className="sub">تعليم: {s.education}</div>}
                  {s.certificates?.length > 0 && <div className="sub">شهادات: {s.certificates.join('، ')}</div>}
                  <div className="row" style={{ gap: 6 }}>
                    <button className="btn" onClick={() => openFile(r)}><Icon name="doc" size={16} /> افتح الملف</button>
                    <button className="btn" disabled={busy === r.cv_id} onClick={() => reread(r)}><Icon name="refresh" size={16} /> {busy === r.cv_id ? 'يقرأ…' : 'اقرأه مرة ثانية'}</button>
                  </div>
                </div>)}
            </div>)
        })}
      </div>
      <Pager {...pg} />

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <strong>وظايف ما ينطلب منها CV</strong>
        <div className="chips">
          {excluded.map((x) => <button key={x} className="chip on" onClick={() => saveExcluded(excluded.filter((y) => y !== x))}>{x} ✕</button>)}
        </div>
        <div className="row" style={{ gap: 6 }}>
          <input className="input" placeholder="مثلاً: كول سنتر" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
          <button className="btn" disabled={!newTitle.trim()} onClick={() => { saveExcluded([...excluded, newTitle.trim()]); setNewTitle('') }}>أضف</button>
        </div>
        <div className="sub">لازم الاسم يكون نفس المسمى الوظيفي في بروفايل الموظف. السواقين مستثنين دائماً.</div>
      </div>
      </>}
    </div>)
}

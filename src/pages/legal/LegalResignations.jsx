import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg, fmtDate } from '../../lib/supabase'
import { FormEditor } from './LegalForms.jsx'

const ST = { pending: ['amber', 'تنتظر قراركم'], accepted: ['ok', 'مقبولة'], rejected: ['red', 'مرفوضة'], withdrawn: ['gray', 'سحبها الموظف'] }
const EMP_COLS = 'id,full_name,name_ar,name_en,job_title,nationality,civil_id,passport_no,hire_date'

// Resignations the staff sent from their own page. Owners accept (with the last day) or reject, and can print the signed form.
export default function LegalResignations({ me, ro, canForms = true }) {
  const [rows, setRows] = useState(null)
  const [emps, setEmps] = useState([])
  const [company, setCompany] = useState({})
  const [print, setPrint] = useState(null)
  const [draft, setDraft] = useState({})
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('resignations').select('*').order('submitted_at', { ascending: false }).limit(100),
      supabase.from('employees').select(EMP_COLS).order('full_name'),
      supabase.from('legal_settings').select('*').eq('id', 1).maybeSingle(),
    ])
    if (a.error) setErr(errMsg(a.error))
    setRows(a.data || []); setEmps(b.data || []); setCompany(c.data || {})
  }, [])
  useEffect(() => { load() }, [load])
  const emp = (id) => emps.find((e) => e.id === id)
  const decide = async (r, accept) => {
    const d = draft[r.id] || {}
    const { error } = await supabase.rpc('decide_resignation', { p_id: r.id, p_accept: accept, p_note: d.note || null, p_last_day: d.last || null })
    if (error) return setErr(errMsg(error))
    load()
  }

  if (print) return <FormEditor form={{ form_type: 'resignation', fields: print.fields }} emps={emps} company={company} me={me} signature={print.signature} onClose={() => setPrint(null)} />
  if (rows === null) return <div className="center"><div className="spinner" /></div>
  return (
    <div className="grid" style={{ gap: 12 }}>
      {err && <div className="error">{err}</div>}
      <div className="notice">الموظف يقدم الاستقالة من صفحته في HR ويوقع عليها. توصلكم هني، وتوصله قراركم. مهلة الإخطار المحسوبة (3 شهور، المادة 44) تقريبية، تأكدوا منها.</div>
      {rows.length === 0 && <div className="empty">ما في طلبات استقالة.</div>}
      {rows.map((r) => {
        const e = emp(r.employee_id) || {}
        const d = draft[r.id] || {}
        return (
          <div key={r.id} className="card grid" style={{ gap: 8 }}>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <b className="grow">{e.full_name || 'موظف'}</b>
              <span className={`pill ${ST[r.status][0]}`}>{ST[r.status][1]}</span>
            </div>
            <div className="sub">{[e.job_title, `قدّمها ${fmtDate(r.submitted_at)}`, r.requested_last_day && `يطلب آخر يوم ${fmtDate(r.requested_last_day)}`, `نهاية الإخطار تقريباً ${fmtDate(r.notice_end)}`].filter(Boolean).join(' · ')}</div>
            {r.reason && <div style={{ whiteSpace: 'pre-wrap' }}>{r.reason}</div>}
            {r.status === 'accepted' && <div className="sub">آخر يوم متفق عليه: {fmtDate(r.agreed_last_day)}</div>}
            {r.decision_note && <div className="sub">ملاحظتكم: {r.decision_note}</div>}
            {r.status === 'pending' && !ro && (
              <div className="grid" style={{ gap: 8 }}>
                <div className="field"><label htmlFor={`rl-${r.id}`}>آخر يوم عمل نتفق عليه</label>
                  <input id={`rl-${r.id}`} className="input" type="date" value={d.last ?? (r.requested_last_day || r.notice_end || '')} onChange={(x) => setDraft({ ...draft, [r.id]: { ...d, last: x.target.value } })} /></div>
                <input className="input" placeholder="ملاحظة للموظف (اختياري)" value={d.note || ''} onChange={(x) => setDraft({ ...draft, [r.id]: { ...d, note: x.target.value } })} />
                <div className="row"><button type="button" className="btn primary" onClick={() => decide(r, true)}>قبول</button><button type="button" className="btn danger" onClick={() => decide(r, false)}>رفض</button></div>
              </div>
            )}
            {canForms && <button type="button" className="chip" style={{ justifySelf: 'start' }}
              onClick={() => setPrint({ signature: r.signature_path, fields: { employee_id: r.employee_id, submit_date: String(r.submitted_at).slice(0, 10), last_day: r.agreed_last_day || r.requested_last_day || '', reason: r.reason || '' } })}>طباعة نموذج الاستقالة</button>}
          </div>
        )
      })}
    </div>
  )
}

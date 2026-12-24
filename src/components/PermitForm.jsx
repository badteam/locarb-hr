import { useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import Icon from './Icon.jsx'

// The salary written on a work permit, kept beside the basic salary to compare. It never replaces it.
// read: what the reader found on the paper. filePath(employeeId) puts the paper in the payroll-only folder and returns the path.
export function PermitForm({ employees, employeeId, read = {}, basic, filePath, onSaved }) {
  const unsure = read.uncertain_fields || []
  const [f, setF] = useState({ emp: employeeId || '', salary: Number(read.permit_salary) > 0 && !unsure.includes('permit_salary') ? String(Number(read.permit_salary)) : '',
    no: read.permit_no || '', issue: read.issue_date || '', expiry: read.expiry_date || '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = async () => {
    setBusy(true); setErr('')
    try {
      const permit_path = await filePath(f.emp)
      const { error } = await supabase.from('employee_pay_info').upsert({ employee_id: f.emp, permit_salary: Number(f.salary), permit_no: f.no || null, permit_issue: f.issue || null, permit_expiry: f.expiry || null, permit_path, updated_at: new Date().toISOString() })
      if (error) throw error
      onSaved(`انحفظ معاش إذن العمل: ${Number(f.salary).toFixed(3)} د.ك`)
    } catch (e) { setErr(errMsg(e)) }
    setBusy(false)
  }
  const diff = basic != null && Number(f.salary) > 0 ? Number(f.salary) - Number(basic) : 0
  return (
    <div className="form" style={{ gap: 10 }}>
      {String(read.suspicious_text || '').trim() && <div className="warn"><Icon name="warn" /> الورقة فيها كلام موجّه للذكاء. راجع المعاش بنفسك.</div>}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {employees && <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="pe">الموظف</label>
          <select id="pe" className="input" value={f.emp} onChange={set('emp')}><option value="">اختار الموظف…</option>{employees.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select>
          {read.holder_name && <span className="sub">الاسم في الإذن: <bdi>{read.holder_name}</bdi></span>}</div>}
        <div className="field"><label htmlFor="ps">المعاش في الإذن (د.ك)</label><input id="ps" className="input num" type="number" inputMode="decimal" step="0.001" min="0" value={f.salary} onChange={set('salary')} /></div>
        <div className="field"><label htmlFor="pn">رقم الإذن</label><input id="pn" className="input ltr" value={f.no} onChange={set('no')} /></div>
        <div className="field"><label htmlFor="pi">تاريخ الإصدار</label><input id="pi" className="input" type="date" value={f.issue} onChange={set('issue')} /></div>
        <div className="field"><label htmlFor="px">تاريخ الانتهاء</label><input id="px" className="input" type="date" value={f.expiry} onChange={set('expiry')} /></div>
      </div>
      {diff !== 0 && <div className="sub">الإذن {diff > 0 ? 'أعلى' : 'أقل'} من الأساسي بـ {Math.abs(diff).toFixed(3)} د.ك. الحساب يبقى على الأساسي.</div>}
      {err && <div className="error">{err}</div>}
      <button type="button" className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy || !f.emp || !(Number(f.salary) > 0)} onClick={save}>{busy ? <span className="spinner" /> : <Icon name="check" />} احفظ معاش الإذن</button>
    </div>
  )
}

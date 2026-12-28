import { useEffect, useState } from 'react'
import { supabase, fmtDate, todayKuwait } from '../lib/supabase'
import { eos, serviceText, EOS_HINT } from '../lib/eos.js'
import Icon from './Icon.jsx'

const kd = (v) => Number(v || 0).toFixed(3)
const num = (v) => String(Math.round(v * 100) / 100)

// What the sum is built on, kept inside the saved form, so a later raise never changes a settlement already written.
export async function loadBasis(emp) {
  const [s, a] = await Promise.all([
    supabase.from('employee_salaries').select('basic_salary').eq('employee_id', emp.id).maybeSingle(),
    supabase.from('employee_allowances').select('name,amount').eq('employee_id', emp.id).eq('active', true).order('name'),
  ])
  if (s.error || a.error) throw s.error || a.error
  return { hire: emp.hire_date || '', basic: s.data ? Number(s.data.basic_salary) : '', allowances: (a.data || []).map((x) => ({ name: x.name, amount: Number(x.amount) })),
    restDays: (emp.weekly_holidays || []).length >= 2 ? 2 : 1, leave: Number(emp.leave_balance || 0), read_on: todayKuwait() }
}
export const settle = (type, f) => (f.basis ? eos({ ...f.basis, last: type === 'termination' ? f.last_day : f.end_date, reason: type === 'termination' ? 'termination' : f.end_reason, leaveDays: f.leave_days }) : null)

const MISS = { last: 'تاريخ انتهاء الخدمة', reason: 'سبب الانتهاء', wage: 'الراتب الأساسي', hire: 'تاريخ التعيين' }

const Line = ({ label, how, amount, strong }) => (
  <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 12, padding: '7px 0', borderTop: '1px solid var(--line)' }}>
    <span style={{ minWidth: 0 }}>{strong ? <strong>{label}</strong> : label}{how && <div className="sub">{how}</div>}</span>
    <span className={/[؀-ۿ]/.test(amount) ? undefined : 'num'} style={{ whiteSpace: 'nowrap', fontWeight: strong ? 700 : 500, fontSize: strong ? 18 : undefined }}>{amount}</span>
  </div>)

export default function EosCard({ type, f, onBasis, onReload }) {
  const b = f.basis, r = settle(type, f)
  const [more, setMore] = useState(true)
  useEffect(() => setMore(true), [f.employee_id])
  if (!f.employee_id) return null
  if (!b) return <div className="center" style={{ padding: 12 }}><span className="spinner" /></div>
  const last = type === 'termination' ? f.last_day : f.end_date, future = last && last > todayKuwait()
  const s = r?.ok ? r.service : null
  return (
    <section className="line-card" data-eos style={{ gap: 10, minWidth: 0 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><strong>حساب نهاية الخدمة</strong>
        <button type="button" className="chip" onClick={onReload}><Icon name="refresh" size={16} /> حدّث من الملف</button></div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
        <div className="field"><label htmlFor="eo-hire">تاريخ التعيين</label><input id="eo-hire" type="date" className="input" max={todayKuwait()} value={b.hire} onChange={(e) => onBasis({ ...b, hire: e.target.value })} /></div>
        <div className="field"><label htmlFor="eo-basic">الراتب الأساسي (د.ك)</label><input id="eo-basic" className="input num" inputMode="decimal" value={b.basic} onChange={(e) => onBasis({ ...b, basic: e.target.value })} /></div>
      </div>
      {!b.hire && <div className="warn">تاريخ التعيين مو مكتوب في ملفه. خذه من عقده أو إذن العمل، واكتبه في ملفه بعد.</div>}
      {b.allowances.length > 0 && <div className="field"><span className="sub">يدخل مع الأساسي في الحساب:</span>
        {b.allowances.map((a, i) => <label key={i} className="check row" style={{ minHeight: 40 }}><input type="checkbox" checked={!a.out} onChange={(e) => onBasis({ ...b, allowances: b.allowances.map((x, j) => (j === i ? { ...x, out: !e.target.checked } : x)) })} /> <span className="grow">{a.name}</span> <span className="num">{kd(a.amount)}</span></label>)}</div>}
      {type !== 'termination' && EOS_HINT[f.end_reason] && <div className={f.end_reason === 'dismissal_none' ? 'warn' : 'sub'}>{EOS_HINT[f.end_reason]}</div>}
      {r && !r.ok && (r.missing[0] === 'order' ? <div className="error">تاريخ الانتهاء قبل تاريخ التعيين.</div> : <div className="sub">باقي: {r.missing.map((k) => MISS[k]).join('، ')}.</div>)}
      {r?.ok && <>
        <button type="button" className="row" aria-expanded={more} onClick={() => setMore(!more)} style={{ background: 'var(--green-soft)', border: 0, borderRadius: 12, padding: '10px 12px', justifyContent: 'space-between', cursor: 'pointer', textAlign: 'start' }}>
          <span><strong>مكافأة نهاية الخدمة</strong><div className="sub">{more ? 'اضغط لإخفاء الحساب' : 'اضغط تشوف شلون انحسبت'}</div></span><strong style={{ fontSize: 20, whiteSpace: 'nowrap' }}><span className="num">{kd(r.due)}</span> د.ك</strong></button>
        {more && <div>
          <Line label="مدة الخدمة" how={`من ${fmtDate(b.hire)} إلى ${fmtDate(last)}`} amount={serviceText(s)} />
          <Line label="الأجر الشهري" how="آخر أجر مع البدلات المنتظمة (المواد 55 و62)" amount={kd(r.wage)} />
          <Line label="أجر اليوم" how={`${kd(r.wage)} ÷ ${r.divisor} يوم عمل (المادة 67)`} amount={kd(r.daily)} />
          <Line label="أول 5 سنوات" how={`${num(r.y1)} سنة × 15 يوم × ${kd(r.daily)}`} amount={kd(r.first)} />
          {r.y2 > 0 && <Line label="بعد الخمس سنوات" how={`${num(r.y2)} سنة × راتب شهر`} amount={kd(r.after)} />}
          {r.capped && <Line label="الحد الأعلى" how="راتب 18 شهر (المادة 51)" amount={kd(r.cap)} />}
          <Line label="المستحق منها" how={r.rule} amount={r.share[0] === r.share[1] ? 'كاملة' : r.share[0] === 0 ? 'صفر' : `${r.share[0]} من ${r.share[1]}`} />
          <Line strong label="المكافأة" amount={`${kd(r.due)} د.ك`} />
          {type !== 'termination' && <Line label="بدل الإجازة" how={`${num(r.leaveDays)} يوم × ${kd(r.daily)} (المادة 73)`} amount={`${kd(r.leave)} د.ك`} />}
        </div>}
        {future && type !== 'termination' && <div className="sub">رصيد الإجازة لين {fmtDate(b.read_on)}. آخر يوم بعده، فراجع الرصيد وقتها.</div>}
        <div className="sub">بدل مهلة الإخطار مو داخل في هالحساب. المبلغ يراجعه المحامي قبل الدفع.</div>
      </>}
    </section>)
}

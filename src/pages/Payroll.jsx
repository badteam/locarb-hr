import { useEffect, useState, useCallback, useRef } from 'react'
import { supabase, errMsg, todayKuwait } from '../lib/supabase'
import { matches } from '../lib/docs'
import Icon from '../components/Icon.jsx'
import PayslipView from '../components/PayslipView.jsx'
import PaySheet, { PAY_HOW } from '../components/PaySheet.jsx'
import PayrollPrint from '../components/PayrollPrint.jsx'
import Pager from '../components/Pager.jsx'
import { useClientPaged } from '../lib/usePaged'

const money = (n) => Number(n || 0).toFixed(3)
const thisMonth = () => todayKuwait().slice(0, 7)
const KIND = { bonus: ['ok', 'زيادة'], deduction: ['red', 'خصم'] }

function AdjustmentForm({ employees, month, rows, first = {}, onClose, onSaved }) {
  const [emp, setEmp] = useState(first.emp || '')
  const [kind, setKind] = useState(first.kind || 'bonus')
  const [amount, setAmount] = useState('')
  const [m, setM] = useState(month)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const slip = m === month && rows.find((r) => r.employee_id === emp)?.slip
  const fixed = Number(slip?.allowances_total || 0)
  const auto = slip ? Number(slip.absence_deduction) + Number(slip.late_deduction) : 0
  const save = async (e) => {
    e.preventDefault()
    const { error } = await supabase.from('salary_adjustments').insert({ employee_id: emp, kind, amount: Number(amount), period: `${m}-01`, reason: reason || null })
    if (error) setErr(error.message.includes('approved') ? 'كشف هالشهر معتمد، ما ينفع تضيف عليه' : errMsg(error)); else { onSaved(emp, `${m}-01`); onClose() }
  }
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet form" onSubmit={save}>
        <div className="sheet-head"><h2 style={{ fontSize: 20 }}>زيادة / خصم</h2>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        <div className="field"><label htmlFor="ae">الموظف</label>
          <select id="ae" className="input" value={emp} onChange={(e) => setEmp(e.target.value)} required>
            <option value="">اختار الموظف…</option>{employees.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
          </select></div>
        <div className="chips">{Object.entries(KIND).map(([k, [, t]]) => <button type="button" key={k} className={'chip' + (kind === k ? ' on' : '')} onClick={() => setKind(k)}>{t}</button>)}</div>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="field"><label htmlFor="aa">المبلغ (د.ك)</label><input id="aa" type="number" step="0.001" min="0.001" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} required /></div>
          <div className="field"><label htmlFor="am">لشهر</label><input id="am" type="month" className="input" value={m} onChange={(e) => setM(e.target.value)} required /></div>
        </div>
        {kind === 'bonus' && fixed > 0 && <div className="warn">عنده {money(fixed)} زيادة ثابتة كل شهر، وهي محسوبة في راتبه. لا تضيفها مرة ثانية.</div>}
        {kind === 'deduction' && auto > 0 && <div className="warn">الغياب والتأخير انخصم منهم {money(auto)} تلقائي. لا تخصمهم مرة ثانية.</div>}
        <div className="sub">ينطبق على هالشهر بس، وما يتكرر.</div>
        <div className="field"><label htmlFor="ar">السبب</label><input id="ar" className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
        {err && <div className="error">{err}</div>}
        <button className="btn primary block">حفظ</button>
      </form>
    </div>
  )
}

function Settings({ onClose }) {
  const [s, setS] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => { supabase.from('payroll_settings').select('*').eq('id', 1).single().then(({ data }) => setS(data)) }, [])
  if (!s) return null
  const set = (k) => (e) => setS({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const save = async (e) => {
    e.preventDefault()
    const { error } = await supabase.from('payroll_settings').update({
      working_days_per_month: Number(s.working_days_per_month), hours_per_day: Number(s.hours_per_day),
      driver_hours_per_day: Number(s.driver_hours_per_day) || Number(s.hours_per_day), official_grace_minutes: Number(s.official_grace_minutes) || 0, short_hours_tolerance: Number(s.short_hours_tolerance) || 0,
      late_deduction_enabled: s.late_deduction_enabled, absence_deduction_enabled: s.absence_deduction_enabled,
      monthly_leave_accrual: Number(s.monthly_leave_accrual), advance_max_pct: Number(s.advance_max_pct),
      ot_mode: s.ot_mode, ot_rate: Number(s.ot_rate) || 0, ot_multiplier: Number(s.ot_multiplier) || 1,
      ot_offday_factor: Number(s.ot_offday_factor) || 1, ot_min_minutes: Number(s.ot_min_minutes) || 0,
    }).eq('id', 1)
    if (error) setErr(errMsg(error)); else onClose()
  }
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet form" onSubmit={save}>
        <div className="sheet-head"><h2 style={{ fontSize: 20 }}>إعدادات الرواتب</h2>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        <div className="card form" style={{ gap: 10 }}>
          <strong style={{ fontSize: 15 }}>الدوام وساعات العمل</strong>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="field"><label htmlFor="hd">ساعات العمل باليوم (الموظفين)</label><input id="hd" type="number" step="0.5" className="input" value={s.hours_per_day} onChange={set('hours_per_day')} /></div>
            <div className="field"><label htmlFor="dh">ساعات العمل باليوم (السواقين)</label><input id="dh" type="number" step="0.5" className="input" value={s.driver_hours_per_day} onChange={set('driver_hours_per_day')} /></div>
            <div className="field"><label htmlFor="og">سماحية التأخير للدوام الرسمي (دقيقة)</label><input id="og" type="number" className="input" value={s.official_grace_minutes} onChange={set('official_grace_minutes')} /></div>
            <div className="field"><label htmlFor="st">نبهني لو نقص أكثر من (دقيقة)</label><input id="st" type="number" className="input" value={s.short_hours_tolerance} onChange={set('short_hours_tolerance')} /></div>
          </div>
          <div className="sub">الموظف اللي له ساعات خاصة في ملفه، تمشي عليه ساعاته هو.</div>
        </div>
        <div className="field"><label htmlFor="wd">أيام العمل بالشهر</label><input id="wd" type="number" step="0.5" className="input" value={s.working_days_per_month} onChange={set('working_days_per_month')} /></div>
        <label className="check"><input type="checkbox" checked={s.late_deduction_enabled} onChange={set('late_deduction_enabled')} /> خصم التأخير تلقائياً (بالدقيقة)</label>
        <label className="check"><input type="checkbox" checked={s.absence_deduction_enabled} onChange={set('absence_deduction_enabled')} /> خصم الغياب تلقائياً (باليوم)</label>
        <div className="field"><label htmlFor="ac">رصيد الإجازة اللي ينضاف كل شهر (يوم)</label><input id="ac" type="number" step="0.25" className="input" value={s.monthly_leave_accrual} onChange={set('monthly_leave_accrual')} /></div>
        <div className="field"><label htmlFor="amx">أكثر شي ينخصم للسلف بالشهر (% من الأجر)</label><input id="amx" type="number" step="0.5" min="0" max="100" className="input" value={s.advance_max_pct} onChange={set('advance_max_pct')} />
          <div className="sub">قانون العمل يحدد 10%. راجع المحامي قبل ما ترفعها.</div></div>
        <div className="sub">قيمة اليوم = الراتب الأساسي ÷ أيام العمل. قيمة الدقيقة = قيمة اليوم ÷ (الساعات × 60).</div>
        <div className="card form" style={{ gap: 10 }}>
          <strong style={{ fontSize: 15 }}>الإضافي (السعر العام لكل الموظفين)</strong>
          <div className="chips">
            <button type="button" className={'chip' + (s.ot_mode === 'fixed' ? ' on' : '')} onClick={() => setS({ ...s, ot_mode: 'fixed' })}>مبلغ ثابت للساعة</button>
            <button type="button" className={'chip' + (s.ot_mode === 'multiplier' ? ' on' : '')} onClick={() => setS({ ...s, ot_mode: 'multiplier' })}>نسبة من أجر الساعة</button>
          </div>
          {s.ot_mode === 'fixed'
            ? <div className="field"><label htmlFor="otr">سعر الساعة الإضافية (د.ك)</label><input id="otr" type="number" step="0.001" min="0" className="input" value={s.ot_rate} onChange={set('ot_rate')} /></div>
            : <div className="field"><label htmlFor="otm">كم ضعف أجر الساعة العادية</label><input id="otm" type="number" step="0.05" min="1" className="input" value={s.ot_multiplier} onChange={set('ot_multiplier')} />
                <div className="sub">مثلاً 1.25 = أجر الساعة + ٢٥٪. أجر الساعة = الراتب ÷ أيام العمل ÷ ساعات اليوم.</div></div>}
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="field"><label htmlFor="otf">يوم العطلة / الأوف: × كم</label><input id="otf" type="number" step="0.05" min="1" className="input" value={s.ot_offday_factor} onChange={set('ot_offday_factor')} /></div>
            <div className="field"><label htmlFor="otmin">أقل مدة تنحسب (دقيقة)</label><input id="otmin" type="number" step="5" min="0" className="input" value={s.ot_min_minutes} onChange={set('ot_min_minutes')} /></div>
          </div>
          <div className="sub">تقدر تحط سعر خاص لموظف معيّن من صفحته في "الموظفين".</div>
        </div>
        {err && <div className="error">{err}</div>}
        <button className="btn primary block">حفظ</button>
      </form>
    </div>
  )
}

const FILTERS = {
  all: ['الكل', () => true],
  nosalary: ['بدون راتب', (r) => !r.has_salary],
  cash: ['كاش', (r) => r.pay_method === 'cash'],
  knet: ['كي نت', (r) => r.pay_method === 'knet'],
  how: ['ما تحدد الدفع', (r) => !r.pay_method],
  advance: ['عليه سلفة', (r) => Number(r.advance_left) > 0 || Number(r.advance) > 0],
  permit: ['الإذن غير الأساسي', (r) => differs(r)],
}
const differs = (r) => r.permit_salary != null && r.has_salary && Number(r.permit_salary) !== Number(r.salary_now)

// what the record says about this person this month
function Record({ r }) {
  const list = [r.missed_out > 0 && ['amber', `نسيان بصمة ${r.missed_out}`], r.warnings > 0 && ['red', `إنذار ${r.warnings}`], r.rewards > 0 && ['ok', `امتياز ${r.rewards}`],
    r.slip?.no_attendance && ['amber', 'ما له بصمات']].filter(Boolean)
  return list.length ? <span className="chips" style={{ gap: 4 }}>{list.map(([c, t]) => <span key={t} className={'pill ' + c}>{t}</span>)}</span> : <span className="sub">—</span>
}
const Late = ({ r }) => (r.late_times ? <>{r.late_times} مرة<div className="sub">{r.late_minutes} دقيقة{Number(r.slip?.late_deduction) ? ` · خصم ${money(r.slip.late_deduction)}` : ''}</div></> : '—')
const Absent = ({ r }) => (r.slip?.absence_days ? <>{r.slip.absence_days} يوم<div className="sub">{Number(r.slip.absence_deduction) ? `خصم ${money(r.slip.absence_deduction)}` : 'بدون خصم'}</div></> : r.slip ? '—' : <span className="sub">بعد التجهيز</span>)
const Basic = ({ r }) => {
  const now = r.slip ? r.slip.basic_salary : r.salary_now
  return <>{Number(now) > 0 ? <span className="num">{money(now)}</span> : <span className="pill red">بدون راتب</span>}
    {r.permit_salary != null && <div className="sub" style={differs(r) ? { color: 'var(--amber)', fontWeight: 600 } : undefined}>الإذن <span className="num">{money(r.permit_salary)}</span></div>}</>
}
const Advance = ({ r }) => (Number(r.advance) > 0 || Number(r.advance_left) > 0 ? <><span className="num">{money(r.advance)}</span><div className="sub">باقي <span className="num">{money(r.advance_left)}</span></div></> : '—')
const amount = (v, color) => (Number(v) ? <span className="num" style={{ color }}>{money(v)}</span> : '—')

export default function Payroll() {
  const [month, setMonth] = useState(thisMonth())
  const [data, setData] = useState(null)
  const [adjs, setAdjs] = useState([])
  const [emps, setEmps] = useState([])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [open, setOpen] = useState(null)       // employee_id of the open sheet
  const [view, setView] = useState(null)       // payslip on screen
  const [viewLang, setViewLang] = useState('ar')
  const [printing, setPrinting] = useState(false)
  const [adding, setAdding] = useState(null)
  const [settings, setSettings] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const period = `${month}-01`
  const shown = useRef(period)
  shown.current = period

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([supabase.rpc('payroll_month', { p_month: period }),
      supabase.from('salary_adjustments').select('*').eq('period', period).in('kind', ['bonus', 'deduction']).order('created_at', { ascending: false })])
    if (shown.current !== period) return // another month was picked meanwhile
    if (a.error) { setMsg({ ok: false, t: errMsg(a.error) }); return }
    setData(a.data); setAdjs(b.data || [])
  }, [period])
  useEffect(() => { setData(null); setMsg(null); setAsking(false); load() }, [load])
  useEffect(() => { supabase.from('employees').select('id,full_name').eq('active', true).order('full_name').then(({ data: d }) => setEmps(d || [])) }, [])

  const rows = data?.rows || []
  const slips = rows.filter((r) => r.slip)
  const generate = async () => {
    setBusy(true); setMsg(null)
    const { data: n, error } = await supabase.rpc('generate_payslips', { p_month: period })
    setMsg(error ? { ok: false, t: errMsg(error) } : { ok: true, t: `تم تجهيز ${n} كشف. راجعها قبل الاعتماد.` })
    await load(); setBusy(false)
  }
  const approve = async () => {
    setBusy(true); setAsking(false)
    const { data: n, error } = await supabase.rpc('approve_payslips', { p_month: period })
    setMsg(error ? { ok: false, t: errMsg(error) } : { ok: true, t: `تم اعتماد ${n} كشف وإرسالها للموظفين` })
    await load(); setBusy(false)
  }
  // a raise or deduction can change how much of an advance fits, so that person's draft is worked out again
  const recalc = async (emp, p) => { if (rows.find((r) => r.employee_id === emp)?.slip?.status === 'draft' && p === period) await supabase.rpc('payslip_refresh', { p_employee: emp, p_month: p }); load() }
  const delAdj = async (a) => { const { error } = await supabase.from('salary_adjustments').delete().eq('id', a.id); if (error) setMsg({ ok: false, t: errMsg(error) }); recalc(a.employee_id, a.period) }

  const sum = (l) => l.reduce((s, r) => s + Number(r.slip.net_salary), 0)
  const drafts = slips.filter((r) => r.slip.status === 'draft').length
  const found = rows.filter((r) => FILTERS[filter][1](r) && matches(r, q, ['name', 'name_en', 'job', 'branch']))
  const pg = useClientPaged(found, { resetKey: `${period}|${filter}|${q}` })
  const names = Object.fromEntries(rows.map((r) => [r.employee_id, r.name]))
  const left = data?.left_owing || []
  const sheetRow = open && (rows.find((r) => r.employee_id === open) || left.filter((x) => x.employee_id === open).map((x) => ({ ...x, slip: null, gone: true }))[0])

  const exportCsv = () => {
    const head = ['الموظف', 'الوظيفة', 'الفرع', 'الأساسي', 'معاش الإذن', 'البدلات', 'الإضافي', 'زيادة', 'خصم', 'قسط سلفة', 'باقي السلف', 'أيام الغياب', 'خصم الغياب', 'مرات التأخير', 'دقائق التأخير', 'خصم التأخير', 'نسيان بصمة', 'إنذارات', 'امتيازات', 'الدفع', 'الصافي', 'الحالة']
    const lines = slips.map((r) => { const s = r.slip; return [r.name, r.job, r.branch, s.basic_salary, r.permit_salary, s.allowances_total, s.overtime_total, r.bonus, r.deduction, r.advance, r.advance_left, s.absence_days, s.absence_deduction, r.late_times, r.late_minutes, s.late_deduction, r.missed_out, r.warnings, r.rewards, PAY_HOW[r.pay_method], s.net_salary, s.status === 'approved' ? 'معتمد' : 'مسودة'] })
    const csv = '﻿' + [head, ...lines].map((r) => r.map((v) => `"${String(v ?? '').replace(/^([=+@\t])/, "'$1").replace(/"/g, '""')}"`).join(',')).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `payroll_${month}.csv`; a.click()
  }

  if (view) return (
    <div style={{ maxWidth: 760, margin: '0 auto' }}>
      <div className="page-head no-print">
        <button className="btn" onClick={() => setView(null)}>رجوع</button>
        <div className="row"><div className="chips">{[['ar', 'عربي'], ['en', 'English']].map(([k, l]) => <button key={k} className={'chip' + (viewLang === k ? ' on' : '')} onClick={() => setViewLang(k)}>{l}</button>)}</div>
          <button className="btn" onClick={() => window.print()}>طباعة / PDF</button></div>
      </div>
      <PayslipView slip={view.slip} employee={{ full_name: viewLang === 'en' && view.name_en ? view.name_en : view.name, job_title: view.job }} branchName={view.branch} admin={viewLang} />
    </div>
  )
  if (printing) return <PayrollPrint rows={rows} period={period} onBack={() => setPrinting(false)} />

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div><h1>الرواتب</h1><div className="sub">التأخير والغياب ينحسبون من الحضور تلقائياً</div></div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <input type="month" className="input" style={{ width: 170 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="الشهر" />
          <button className="btn" onClick={() => setSettings(true)}>الإعدادات</button>
        </div>
      </div>
      {data?.months?.length > 0 && <div className="chips" aria-label="الشهور المحفوظة">{data.months.slice(0, 12).map((x) => (
        <button key={x.m} className={'chip' + (x.m === month ? ' on' : '')} onClick={() => setMonth(x.m)}>{new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric', numberingSystem: 'latn' }).format(new Date(`${x.m}-01`))}{x.approved ? ' ✓' : ''}</button>))}</div>}

      <div className="grid stats">
        <div className="card stat primary"><div className="label">إجمالي الصافي</div><div className="value num">{money(sum(slips))}</div></div>
        <div className="card stat"><div className="label">كاش</div><div className="value num">{money(sum(slips.filter((r) => r.pay_method === 'cash')))}</div></div>
        <div className="card stat"><div className="label">كي نت</div><div className="value num">{money(sum(slips.filter((r) => r.pay_method === 'knet')))}</div></div>
        <div className="card stat"><div className="label">الكشوف</div><div className="value num">{slips.length}</div>{drafts > 0 && <div className="sub">{drafts} مسودة</div>}</div>
      </div>

      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={busy || !data} onClick={generate}>{busy && <span className="spinner" />} {slips.length ? 'إعادة حساب الكشوف' : 'تجهيز كشوف الشهر'}</button>
        {drafts > 0 && !asking && <button className="btn" disabled={busy} onClick={() => setAsking(true)}>اعتماد وإرسال للموظفين</button>}
        <button className="btn" onClick={() => setAdding({})}><Icon name="plus" /> زيادة / خصم</button>
        {slips.length > 0 && <><button className="btn" onClick={() => setPrinting(true)}>طباعة</button><button className="btn" onClick={exportCsv}>تنزيل Excel</button></>}
      </div>
      {asking && <div className="card form" style={{ gap: 10 }}><strong>اعتماد {drafts} كشف؟</strong><div className="sub">بعد الاعتماد يشوفها الموظفين وما تقدر تعدّلها.</div>
        <div className="row"><button className="btn primary" disabled={busy} onClick={approve}>اعتمد وأرسل</button><button className="btn" onClick={() => setAsking(false)}>رجوع</button></div></div>}
      {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
      {slips.some((r) => r.slip.no_attendance && r.slip.status === 'draft') && <div className="warn">{slips.filter((r) => r.slip.no_attendance && r.slip.status === 'draft').length} موظف ما لهم ولا بصمة في النظام، فما انخصم عليهم غياب. راجعهم قبل الاعتماد.</div>}

      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <input className="input" style={{ maxWidth: 260 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="دوّر بالاسم أو الفرع" aria-label="بحث" />
        <div className="chips">{Object.entries(FILTERS).map(([k, [l, f]]) => { const n = rows.filter(f).length; return (k === 'all' || n > 0) && <button key={k} className={'chip' + (filter === k ? ' on' : '')} onClick={() => setFilter(k)}>{l} {n}</button> })}</div>
      </div>

      {!data ? <div className="empty"><span className="spinner" /></div> : <section>
        {found.length === 0 && <div className="card empty">ما فيه أحد بهالاختيار</div>}
        {found.length > 0 && <div className="card table-wrap pay-desk"><table className="pay-table">
          <thead><tr><th className="who">الموظف</th><th>الأساسي</th><th>البدلات</th><th>الإضافي</th><th>زيادة</th><th>خصم</th><th>قسط السلفة</th><th>الغياب</th><th>التأخير</th><th>السجل</th><th>الدفع</th><th>الصافي</th></tr></thead>
          <tbody>{pg.rows.map((r) => (
            <tr key={r.employee_id}>
              <td className="who"><button type="button" onClick={() => setOpen(r.employee_id)}>{r.name}</button><div className="sub">{[r.job, r.branch].filter(Boolean).join(' · ')}</div></td>
              <td><Basic r={r} /></td><td>{amount(r.slip?.allowances_total)}</td><td>{amount(r.slip?.overtime_total)}</td>
              <td>{amount(r.bonus, 'var(--ok)')}</td><td>{amount(r.deduction, 'var(--red)')}</td><td><Advance r={r} /></td><td><Absent r={r} /></td><td><Late r={r} /></td>
              <td><Record r={r} /></td><td>{PAY_HOW[r.pay_method] || <span className="sub">—</span>}</td><td>{r.slip ? <strong className="num">{money(r.slip.net_salary)}</strong> : <span className="sub">—</span>}</td>
            </tr>))}</tbody></table></div>}
        <div className="pay-cards">{pg.rows.map((r) => (
          <button key={r.employee_id} type="button" className="card pay-card" onClick={() => setOpen(r.employee_id)}>
            <span className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><span><strong>{r.name}</strong><div className="sub">{[r.job, r.branch, PAY_HOW[r.pay_method]].filter(Boolean).join(' · ')}</div></span>
              <span style={{ textAlign: 'end' }}><strong className="num" style={{ fontSize: 18 }}>{r.slip ? money(r.slip.net_salary) : '—'}</strong><div className="sub">الصافي</div></span></span>
            <span className="pay-nums">{[['الأساسي', <Basic key="b" r={r} />], Number(r.bonus) > 0 && ['زيادة', amount(r.bonus, 'var(--ok)')], Number(r.deduction) > 0 && ['خصم', amount(r.deduction, 'var(--red)')],
              (Number(r.advance) > 0 || Number(r.advance_left) > 0) && ['قسط السلفة', <Advance key="a" r={r} />], r.slip?.absence_days > 0 && ['الغياب', <Absent key="x" r={r} />], r.late_times > 0 && ['التأخير', <Late key="l" r={r} />]].filter(Boolean).map(([l, v]) => (
              <span key={l}><span className="sub">{l}</span><div>{v}</div></span>))}</span>
            {(r.missed_out > 0 || r.warnings > 0 || r.rewards > 0 || r.slip?.no_attendance) && <Record r={r} />}
          </button>))}</div>
        <Pager {...pg} />
      </section>}

      {left.length > 0 && <section><h2 style={{ fontSize: 18, marginBottom: 10 }}>تركوا العمل وعليهم سلف</h2>
        <div className="card list" style={{ padding: '4px 14px' }}>{left.map((x) => <div key={x.employee_id} className="list-item"><span className="grow" style={{ fontWeight: 600 }}>{x.name}</span><strong className="num">{money(x.left)}</strong><button className="chip" onClick={() => setOpen(x.employee_id)}>افتح</button></div>)}</div></section>}

      <section>
        <h2 style={{ fontSize: 18, marginBottom: 10 }}>الزيادات والخصومات لهالشهر</h2>
        <div className="sub" style={{ marginBottom: 8 }}>الإضافي صار من صفحة "الإضافي" بالساعات وبعد الموافقة.</div>
        <div className="card list" style={{ padding: '4px 14px' }}>
          {adjs.length === 0 ? <div className="empty">ما فيه شي لهالشهر</div> : adjs.map((a) => (
            <div key={a.id} className="list-item">
              <span className={'pill ' + (a.advance_id ? 'amber' : KIND[a.kind][0])}>{a.advance_id ? 'سلفة' : KIND[a.kind][1]}</span>
              <div className="grow"><div style={{ fontWeight: 600 }}>{names[a.employee_id]}</div><div className="sub">{a.reason || '—'}</div></div>
              <strong className="ltr">{money(a.amount)}</strong>
              {a.advance_id ? <button className="chip" onClick={() => setOpen(a.employee_id)}>افتح</button> : !a.notice_id && <button className="btn danger" style={{ minHeight: 36 }} onClick={() => delAdj(a)}>حذف</button>}
            </div>
          ))}
        </div>
      </section>

      {sheetRow && !adding && <PaySheet key={open} row={sheetRow} period={period} pct={Number(data.advance_max_pct)} onClose={() => setOpen(null)} onChanged={load}
        onAdjust={(kind) => setAdding({ emp: open, kind })} onSlip={() => { setView(sheetRow); setOpen(null) }} />}
      {adding && <AdjustmentForm employees={emps} month={month} rows={rows} first={adding} onClose={() => setAdding(null)} onSaved={recalc} />}
      {settings && <Settings onClose={() => { setSettings(false); load() }} />}
    </div>
  )
}

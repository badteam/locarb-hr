import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg, fmtDate, todayKuwait } from '../lib/supabase'
import { readFile, readError, openFile, ACCEPT } from '../lib/ai'
import { compressImage, ext } from '../lib/docs'
import { useAccess } from '../lib/access.jsx'
import Icon from './Icon.jsx'
import { PermitForm } from './PermitForm.jsx'

const money = (n) => Number(n || 0).toFixed(3)
export const PAY_HOW = { cash: 'كاش', knet: 'كي نت' }
const monthName = (p) => new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric', numberingSystem: 'latn' }).format(new Date(p))
const advErr = (e) => {
  const m = e?.message || ''
  if (m.includes('over the legal share')) return 'المبلغ أكثر من الحد الشهري للسلف'
  if (m.includes('more than the advance')) return 'المبلغ أكثر من الباقي على السلفة'
  if (m.includes('less than already taken')) return 'المبلغ أقل من اللي انخصم لين الحين'
  if (m.includes('advance already started')) return 'انخصم من هالسلفة شي، فما تنلغي. تقدر توقف قسط الشهر أو تسجل سداد.'
  if (m.includes('advance needs')) return 'اكتب المبلغ والقسط والشهر'
  if (m.includes('payslip not ready')) return 'جهّز كشوف هالشهر أول'
  return errMsg(e)
}

function Advances({ emp, period, slip, wage, pct, gone, onChanged }) {
  const cap = Math.round(wage * pct * 10) / 1000
  const blank = { id: null, amount: '', monthly: '', given_at: todayKuwait(), start: period.slice(0, 7), note: '' }
  const [list, setList] = useState(null)
  const [f, setF] = useState(null)
  const [act, setAct] = useState(null) // { id, what: 'month' | 'repay', v }
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => supabase.rpc('employee_advances_list', { p_employee: emp }).then(({ data }) => setList(data || [])), [emp])
  useEffect(() => { load() }, [load])
  const run = async (fn, args, after) => {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) { setErr(advErr(error)); return }
    after?.(); setAct(null); await load(); onChanged()
  }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const locked = slip?.status === 'approved'
  return (
    <section className="card form" style={{ gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><strong>السلف والمديونية</strong>
        {!f && !gone && <button type="button" className="chip" onClick={() => { setErr(''); setF(blank) }}>سلفة جديدة</button>}</div>
      {f && <form className="form" style={{ gap: 10 }} onSubmit={(e) => { e.preventDefault(); run('advance_save', { p: { id: f.id, employee_id: emp, amount: Number(f.amount), monthly: Number(f.monthly), given_at: f.given_at, start_period: `${f.start}-01`, note: f.note } }, () => setF(null)) }}>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="field"><label htmlFor="va">المبلغ (د.ك)</label><input id="va" className="input num" type="number" inputMode="decimal" step="0.001" min="0.001" required value={f.amount} onChange={set('amount')} /></div>
          <div className="field"><label htmlFor="vm">القسط بالشهر</label><input id="vm" className="input num" type="number" inputMode="decimal" step="0.001" min="0.001" required value={f.monthly} onChange={set('monthly')} /></div>
          {!f.id && <div className="field"><label htmlFor="vg">تاريخ الاستلام</label><input id="vg" className="input" type="date" max={todayKuwait()} required value={f.given_at} onChange={set('given_at')} /></div>}
          <div className="field"><label htmlFor="vs">أول شهر ينخصم</label><input id="vs" className="input" type="month" required value={f.start} onChange={set('start')} /></div>
        </div>
        <div className="field"><label htmlFor="vn">ملاحظة</label><input id="vn" className="input" value={f.note} onChange={set('note')} /></div>
        {wage > 0 ? <div className={Number(f.monthly) > cap ? 'warn' : 'sub'}>الحد {pct}% من الأجر، يعني {money(cap)} د.ك بالشهر لكل السلف.{Number(f.monthly) > cap ? ' القسط ينزل للحد لحاله.' : ''}</div>
          : <div className="warn">الموظف بدون راتب في النظام، فما ينخصم منه شي لين ينكتب.</div>}
        <div className="row"><button className="btn primary" disabled={busy}>حفظ</button><button type="button" className="btn" onClick={() => setF(null)}>رجوع</button></div>
      </form>}
      {err && <div className="error">{err}</div>}
      {!list ? <span className="spinner" /> : list.filter((a) => !a.cancelled).length === 0 ? !f && <div className="sub">ما عليه شي.</div> : list.filter((a) => !a.cancelled).map((a) => {
        const now = a.taken.find((x) => x.period === period), left = Number(a.left), started = a.taken.some((x) => x.approved) || a.repaid.length > 0
        const skipped = a.skip_periods.includes(period)
        return (
          <div key={a.id} style={{ borderTop: '1px solid var(--line)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <span><strong className="num">{money(a.amount)}</strong> <span className="sub">من {fmtDate(a.given_at)}{a.note ? ` · ${a.note}` : ''}</span></span>
              <span className={'pill ' + (left > 0 ? 'amber' : 'ok')}>{left > 0 ? `باقي ${money(left)}` : 'خلصت'}</span></div>
            <div className="bar"><div style={{ width: `${Math.min(100, 100 - (left / Number(a.amount)) * 100)}%` }} /></div>
            <div className="sub">{left > 0 ? `القسط ${money(a.monthly)}. ` : ''}{monthName(period)}: {now ? `${money(now.amount)}${now.approved ? '' : ' (بعد الاعتماد)'}` : skipped ? 'موقوف هالشهر' : 'ما فيه قسط'}</div>
            {left > 0 && act?.id !== a.id && <div className="chips">
              {!locked && slip && <button type="button" className="chip" onClick={() => { setErr(''); setAct({ id: a.id, what: 'month', v: now ? String(Number(now.amount)) : '' }) }}>قسط هالشهر</button>}
              <button type="button" className="chip" onClick={() => { setErr(''); setAct({ id: a.id, what: 'repay', v: '', d: todayKuwait() }) }}>سداد باليد</button>
              <button type="button" className="chip" onClick={() => { setErr(''); setF({ id: a.id, amount: String(Number(a.amount)), monthly: String(Number(a.monthly)), given_at: a.given_at, start: a.start_period.slice(0, 7), note: a.note || '' }) }}>تعديل</button>
              {!started && <button type="button" className="chip" disabled={busy} onClick={() => run('advance_cancel', { p_advance: a.id })}>إلغاء</button>}</div>}
            {act?.id === a.id && <div className="form" style={{ gap: 8 }}>
              <div className="row" style={{ flexWrap: 'wrap' }}>
                <input className="input num" style={{ width: 130 }} type="number" inputMode="decimal" step="0.001" min="0" value={act.v} onChange={(e) => setAct({ ...act, v: e.target.value })} aria-label="المبلغ (د.ك)" placeholder="المبلغ" />
                {act.what === 'repay' && <input className="input" style={{ width: 160 }} type="date" max={todayKuwait()} value={act.d} onChange={(e) => setAct({ ...act, d: e.target.value })} aria-label="تاريخ السداد" />}
                <button type="button" className="btn primary" disabled={busy || !(Number(act.v) > 0)} onClick={() => (act.what === 'month' ? run('advance_month', { p_advance: a.id, p_month: period, p_amount: Number(act.v) }) : run('advance_repay', { p_advance: a.id, p_amount: Number(act.v), p_date: act.d, p_note: null }))}>حفظ</button>
                <button type="button" className="btn" onClick={() => setAct(null)}>رجوع</button></div>
              {act.what === 'month' && <div className="chips"><button type="button" className="chip" disabled={busy} onClick={() => run('advance_month', { p_advance: a.id, p_month: period, p_amount: 0 })}>بدون قسط هالشهر</button>
                <button type="button" className="chip" disabled={busy} onClick={() => run('advance_month', { p_advance: a.id, p_month: period, p_amount: null })}>رجّعه تلقائي</button></div>}</div>}
            {(a.repaid.length > 0 || a.taken.length > 0) && <details><summary className="sub" style={{ cursor: 'pointer', padding: '6px 0' }}>السجل</summary>
              {a.taken.map((x) => <div key={x.period} className="row sub" style={{ justifyContent: 'space-between' }}><span>قسط {monthName(x.period)}{x.approved ? '' : ' (مسودة)'}</span><span className="num">{money(x.amount)}</span></div>)}
              {a.repaid.map((x, i) => <div key={i} className="row sub" style={{ justifyContent: 'space-between' }}><span>سداد باليد {fmtDate(x.paid_at)}</span><span className="num">{money(x.amount)}</span></div>)}</details>}
          </div>)
      })}
    </section>
  )
}

// The month in numbers, right where a raise or a deduction is decided. Zeros stay on screen: they say "looked, none".
function MonthCounts({ row }) {
  const s = row.slip, cut = (v) => (Number(v) > 0 ? `انخصم ${money(v)}` : 'بدون خصم')
  const list = [
    ['غيابات', s && !s.no_attendance ? s.absence_days : '—', !s ? 'جهّز كشف الشهر أول' : s.no_attendance ? 'ما له بصمات' : cut(s.absence_deduction), s?.absence_days > 0 && 'red'],
    ['تأخير', row.late_times, [row.late_times > 0 && `${row.late_minutes} دقيقة`, s && cut(s.late_deduction)].filter(Boolean).join(' · '), row.late_times > 0 && 'amber'],
    ['أغلاط بصمة', row.missed_out, row.punch_fixed > 0 ? `${row.punch_fixed} منها انقبل تعديلها` : 'نسيان بصمة', row.missed_out > 0 && 'amber'],
    ['إنذارات', row.warnings, '', row.warnings > 0 && 'red'],
    ['امتيازات', row.rewards, '', row.rewards > 0 && 'ok'],
  ]
  const auto = s ? Number(s.absence_deduction) + Number(s.late_deduction) : 0
  return <>
    <div className="month-counts">{list.map(([l, n, sub, c]) => <div key={l} className={c || ''}><span>{l}</span><strong className="num">{n}</strong>{sub && <small>{sub}</small>}</div>)}</div>
    {auto > 0 && <div className="warn">الغياب والتأخير انخصم منهم {money(auto)} تلقائي. لا تخصمهم مرة ثانية.</div>}
  </>
}

// Good marks of the month. Owners write them; they only count, a raise is its own button.
function Rewards({ emp, period, total, locked, onChanged }) {
  const { access } = useAccess()
  const next = new Date(`${period}T00:00:00Z`); next.setUTCMonth(next.getUTCMonth() + 1)
  const last = new Date(next - 864e5).toISOString().slice(0, 10), today = todayKuwait(), max = last < today ? last : today
  const [list, setList] = useState([])
  const [f, setF] = useState(null)
  const [undo, setUndo] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => supabase.from('employee_rewards').select('id,given_on,note').eq('employee_id', emp).is('cancelled_at', null).gte('given_on', period).lte('given_on', last).order('given_on').then(({ data }) => setList(data || [])), [emp, period, last])
  useEffect(() => { load() }, [load])
  const run = async (fn, args) => {
    setBusy(true); setErr('')
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) { setErr(error.message?.includes('duplicate key') ? 'هالامتياز مسجل من قبل' : error.message?.includes('already approved') ? 'الشهر معتمد، فعدده ما يتغير' : errMsg(error)); return }
    setF(null); setUndo(null); await load(); onChanged()
  }
  const can = access?.is_owner && !locked && max >= period, kudos = total - list.length
  if (!can && !list.length && !(kudos > 0)) return null
  return (
    <div className="form" style={{ gap: 8, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><strong>الامتيازات</strong>{can && !f && <button type="button" className="chip" onClick={() => { setErr(''); setF({ note: '', on: max }) }}>امتياز جديد</button>}</div>
      {f && <form className="form" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); run('reward_add', { p_employee: emp, p_date: f.on, p_note: f.note }) }}>
        <div className="field"><label htmlFor="rwn">ليش يستاهل؟</label><input id="rwn" className="input" required maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
        <div className="field"><label htmlFor="rwd">التاريخ</label><input id="rwd" className="input" type="date" required min={period} max={max} value={f.on} onChange={(e) => setF({ ...f, on: e.target.value })} /></div>
        <div className="sub">ينحسب في العدد بس، والموظف ما يشوفه. لو تبي تزيد راتبه، اضغط «زيادة لهالشهر».</div>
        <div className="row"><button className="btn primary" disabled={busy || !f.note.trim()}>سجّل الامتياز</button><button type="button" className="btn" onClick={() => setF(null)}>رجوع</button></div>
      </form>}
      {err && <div className="error">{err}</div>}
      {list.map((w) => <div key={w.id} className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><span>{w.note}<div className="sub">{fmtDate(w.given_on)}</div></span>
        {can && (undo === w.id ? <span className="row"><button type="button" className="btn danger" disabled={busy} onClick={() => run('reward_cancel', { p_reward: w.id })}>أكيد، الغه</button><button type="button" className="btn" onClick={() => setUndo(null)}>رجوع</button></span>
          : <button type="button" className="chip" onClick={() => { setErr(''); setUndo(w.id) }}>إلغاء الامتياز</button>)}</div>)}
      {kudos > 0 && <div className="sub">{kudos} من «آخر تكريم» في الصفحة الرئيسية</div>}
    </div>)
}

// One person in the month on screen: basic salary, work permit, cash or K-Net, advances.
export default function PaySheet({ row, period, pct, onClose, onChanged, onAdjust, onSlip }) {
  const emp = row.employee_id, slip = row.slip, locked = slip?.status === 'approved'
  const [info, setInfo] = useState(null)
  const [basic, setBasic] = useState(row.salary_now != null ? String(Number(row.salary_now)) : '')
  const [permit, setPermit] = useState(null) // { state: 'read' } | { read, file }
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => supabase.from('employee_pay_info').select('*').eq('employee_id', emp).maybeSingle().then(({ data }) => setInfo(data || {})), [emp])
  useEffect(() => { load() }, [load])
  const refresh = async () => { if (slip && !locked) await supabase.rpc('payslip_refresh', { p_employee: emp, p_month: period }); onChanged() }
  const saveBasic = async () => {
    setBusy(true); setMsg(null)
    const { error } = await supabase.from('employee_salaries').upsert({ employee_id: emp, basic_salary: Number(basic), updated_at: new Date().toISOString() })
    if (error) setMsg({ ok: false, t: errMsg(error) }); else { setMsg({ ok: true, t: locked ? 'انحفظ. كشف هالشهر معتمد فما يتغير.' : 'انحفظ الراتب الأساسي' }); await refresh() }
    setBusy(false)
  }
  const how = async (m) => {
    setMsg(null)
    const { error } = await supabase.from('employee_pay_info').upsert({ employee_id: emp, pay_method: info.pay_method === m ? null : m, updated_at: new Date().toISOString() })
    if (error) setMsg({ ok: false, t: errMsg(error) }); else { load(); onChanged() }
  }
  const put = async (file) => {
    const x = await compressImage(file), path = `${emp}/${crypto.randomUUID()}.${ext(x)}`
    const { error } = await supabase.storage.from('payroll-docs').upload(path, x, { contentType: x.type || 'image/jpeg' })
    if (error) throw error
    return path
  }
  const takePermit = async (file) => {
    if (!file) return
    setMsg(null); setPermit({ state: 'read' })
    try {
      const path = await put(file)
      const r = await readFile('work_permit', [path], { bucket: 'payroll-docs' })
      if (r.ok && r.data?.is_work_permit === false) { setMsg({ ok: false, t: 'الورقة هذي مو إذن عمل.' }); setPermit(null); return }
      const other = r.ok && r.match?.employee && r.match.employee.id !== emp ? r.match.employee.name : ''
      setPermit({ read: r.ok ? r.data : {}, path, note: r.ok ? '' : readError(r), other })
    } catch (e) { setMsg({ ok: false, t: errMsg(e) }); setPermit(null) }
  }
  // the fixed extras paid every month (the yearly raise is one of them), so nobody adds them again as a raise for this month
  const [fixed, setFixed] = useState([])
  useEffect(() => { if (!slip) supabase.from('employee_allowances').select('name, amount').eq('employee_id', emp).eq('active', true).order('created_at').then(({ data }) => setFixed(data || [])) }, [emp, slip])
  const extras = (slip ? slip.allowances || [] : fixed).filter((x) => Number(x.amount)), allow = extras.reduce((t, x) => t + Number(x.amount), 0)
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet form">
        <div className="sheet-head" style={{ marginBottom: 0 }}><div><h2 style={{ fontSize: 20 }}>{row.name}</h2><div className="sub">{[row.job, row.branch, monthName(period)].filter(Boolean).join(' · ')}</div></div>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        {locked && <div className="notice">كشف هالشهر معتمد ومقفول.</div>}
        {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
        {!row.gone && <><section className="card form" style={{ gap: 10 }}>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <div className="field grow"><label htmlFor="sb">الراتب الأساسي (د.ك)</label><input id="sb" className="input num" type="number" inputMode="decimal" step="0.001" min="0" value={basic} onChange={(e) => setBasic(e.target.value)} /></div>
            <button type="button" className="btn primary" disabled={busy || basic === '' || Number(basic) === Number(row.salary_now ?? NaN)} onClick={saveBasic}>حفظ</button></div>
          {extras.length > 0 && <div data-fixed>
            {extras.map((x, i) => <div key={i} className="row" style={{ justifyContent: 'space-between' }}><span>{x.name} <span className="sub">كل شهر</span></span><strong className="num">{money(x.amount)}</strong></div>)}
            <div className="row" style={{ justifyContent: 'space-between' }}><span>الأساسي مع الزيادات</span><strong className="num">{money(Number((slip ? slip.basic_salary : row.salary_now) || 0) + allow)}</strong></div></div>}
          <div className="field"><span className="lbl">يستلم راتبه</span><div className="chips">{Object.entries(PAY_HOW).map(([k, l]) => <button type="button" key={k} disabled={!info} className={'chip' + (info?.pay_method === k ? ' on' : '')} onClick={() => how(k)}>{l}</button>)}</div></div>
          <div className="row" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 10 }}><strong>سجل {monthName(period)}</strong>{slip && <span>الصافي <strong className="num">{money(slip.net_salary)}</strong></span>}</div>
          <MonthCounts row={row} />
          {(Number(row.bonus) > 0 || Number(row.deduction) > 0) && <div className="sub">{[Number(row.bonus) > 0 && `زيادة ${money(row.bonus)}`, Number(row.deduction) > 0 && `خصم ${money(row.deduction)}`].filter(Boolean).join(' · ')}</div>}
          {!locked && <div className="chips"><button type="button" className="chip" onClick={() => onAdjust('bonus')}>زيادة لهالشهر</button><button type="button" className="chip" onClick={() => onAdjust('deduction')}>خصم لهالشهر</button></div>}
          <Rewards emp={emp} period={period} total={row.rewards} locked={locked} onChanged={onChanged} />
        </section>
        <section className="card form" style={{ gap: 10 }}>
          <strong>إذن العمل</strong>
          {info?.permit_salary != null && <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span>المعاش في الإذن <strong className="num">{money(info.permit_salary)}</strong><div className="sub">{info.permit_expiry ? `ينتهي ${fmtDate(info.permit_expiry)}` : ''}</div></span>
            {info.permit_path && <button type="button" className="chip" onClick={() => openFile('payroll-docs', info.permit_path)}>افتح الورقة</button>}</div>}
          {!permit && <label className="upload" style={{ height: 80 }}><input type="file" accept={ACCEPT} onChange={(e) => { takePermit(e.target.files?.[0]); e.target.value = '' }} /><Icon name="camera" /><span>{info?.permit_salary != null ? 'ارفع إذن أحدث' : 'صورة إذن العمل أو PDF'}</span></label>}
          {permit?.state === 'read' && <div className="sub row"><span className="spinner" /> يقرا الإذن…</div>}
          {permit?.read && <>
            {permit.note && <div className="warn">{permit.note}</div>}
            {permit.other && <div className="warn"><Icon name="warn" /> الإذن مكتوب باسم {permit.other}. تأكد إنه لهالموظف.</div>}
            <PermitForm employeeId={emp} read={permit.read} basic={row.salary_now} filePath={async () => permit.path} onSaved={(t) => { setPermit(null); setMsg({ ok: true, t }); load(); onChanged() }} />
            <button type="button" className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => setPermit(null)}>رجوع</button></>}
        </section></>}
        <Advances emp={emp} period={period} slip={slip} wage={Number(basic || 0) + allow} pct={pct} gone={row.gone} onChanged={onChanged} />
        {slip && <button type="button" className="btn block" onClick={onSlip}>كشف الراتب</button>}
      </div>
    </div>
  )
}

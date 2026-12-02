import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, todayKuwait, errMsg } from '../lib/supabase'
import { useAccess } from '../lib/access.jsx'
import Icon from '../components/Icon.jsx'
import { downloadXlsx } from '../lib/xlsx.js'
import RosterHelp from '../components/RosterHelp.jsx'

// جدول دوام الموظفين (Roster). Month grid: employees grouped by branch × days. Pick a shift from the palette and tap /
// drag over days to paint; tap a day (without a shift picked) to edit it, mark sick and find a cover. Day view: who is on
// at each branch hour by hour. Nothing reaches the staff (or the punch rules) until the month is published.

const WD = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'] // Sun..Sat
const KIND_LABEL = { work: 'دوام', off: 'أوف', leave: 'إجازة', sick: 'مريض' }
const KIND_COLOR = { off: '#8A8F87', leave: '#B7791F', sick: '#C53030' }
const MAX_WEEK_MIN = 48 * 60 // Kuwait private sector: 48 hours a week
const MAX_STREAK = 6          // a rest day after 6 working days

const hhmm = (x) => (x ? String(x).slice(0, 5) : '')
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0) }
const shiftMin = (r) => (r?.kind === 'work' && r.start_time ? ((toMin(r.end_time) - toMin(r.start_time)) + 1440) % 1440 || 1440 : 0)
const iso = (d) => d.toISOString().slice(0, 10)
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d) }
const monthDays = (m) => { const out = []; let d = m; while (d.slice(0, 7) === m.slice(0, 7)) { out.push(d); d = addDays(d, 1) } return out }
const shiftMonth = (m, n) => { const d = new Date(m + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n, 1); return iso(d) }
const wd = (s) => new Date(s + 'T12:00:00Z').getUTCDay()
const key = (e, d) => e + '|' + d
const shortTime = (t) => { const [h, m] = hhmm(t).split(':'); return String(Number(h)) + (m !== '00' ? ':' + m : '') }
const monthName = (m) => new Intl.DateTimeFormat('ar-KW', { month: 'long', year: 'numeric', timeZone: 'UTC', numberingSystem: 'latn' }).format(new Date(m + 'T12:00:00Z'))
const dayName = (s) => new Intl.DateTimeFormat('ar-KW', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC', numberingSystem: 'latn' }).format(new Date(s + 'T12:00:00Z'))
const median = (a) => { const s = a.filter((x) => x > 0).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0 }
const branchShort = (n) => (n || '').replace(/^ال/, '').slice(0, 4)

export default function Roster() {
  const { access, can } = useAccess()
  const today = todayKuwait()
  const [month, setMonth] = useState(today.slice(0, 7) + '-01')
  const [view, setView] = useState('month')
  const [day, setDay] = useState(today)
  const [branches, setBranches] = useState([])
  const [emps, setEmps] = useState([])
  const [leaves, setLeaves] = useState([])
  const [tpls, setTpls] = useState([])
  const [rows, setRows] = useState({})
  const [published, setPublished] = useState(null)
  const [filter, setFilter] = useState('all')
  const [tool, setTool] = useState(null)            // null = tap to edit | {type:'tpl',t} | {type:'erase'} | {type:'custom',start,end}
  const [paintBranch, setPaintBranch] = useState('home')
  const [status, setStatus] = useState('')
  const [err, setErr] = useState('')
  const [cell, setCell] = useState(null)            // {emp, day}
  const [empSheet, setEmpSheet] = useState(null)
  const [tplSheet, setTplSheet] = useState(false)
  const [publishSheet, setPublishSheet] = useState(false)
  const [help, setHelp] = useState(false)
  const [loading, setLoading] = useState(true)
  const pending = useRef(new Map())                 // key -> change
  const befores = useRef(new Map())                 // key -> row before (for undo)
  const undo = useRef([])
  const timer = useRef(null)
  const painting = useRef(false)
  const [undoN, setUndoN] = useState(0)

  const days = useMemo(() => monthDays(month), [month])
  const from = addDays(month, -7)
  const to = days[days.length - 1]

  const load = useCallback(async () => {
    setLoading(true); setErr('')
    // the server returns at most 1000 rows per request: a full month for ~100 staff is ~3000, so read it in pages
    async function allRosterDays(f, t2) {
      const out = []
      for (let i = 0; i < 20; i++) {
        const { data, error } = await supabase.from('roster_days').select('*').gte('day', f).lte('day', t2)
          .order('day').order('employee_id').range(i * 1000, i * 1000 + 999)
        if (error) return { data: out, error }
        out.push(...(data || []))
        if (!data || data.length < 1000) break
      }
      return { data: out }
    }
    const [b, p, t, r, m] = await Promise.all([
      supabase.from('branches').select('id,name,name_en,active').eq('active', true).order('name'),
      supabase.rpc('roster_people', { p_from: from, p_to: to }),
      supabase.from('roster_templates').select('*').eq('active', true).order('sort_order'),
      allRosterDays(from, to),
      supabase.from('roster_months').select('*').eq('month', month).maybeSingle(),
    ])
    if (p.error) setErr(errMsg(p.error))
    setBranches(b.data || [])
    setEmps(p.data?.employees || [])
    setLeaves(p.data?.leaves || [])
    setTpls(t.data || [])
    setRows(Object.fromEntries((r.data || []).map((x) => [key(x.employee_id, x.day), x])))
    setPublished(m.data?.published_at || null)
    setLoading(false)
  }, [from, to, month])
  useEffect(() => { load() }, [load])

  const bmap = useMemo(() => Object.fromEntries(branches.map((b) => [b.id, b])), [branches])
  const emap = useMemo(() => Object.fromEntries(emps.map((e) => [e.id, e])), [emps])
  const tmap = useMemo(() => Object.fromEntries(tpls.map((t) => [t.id, t])), [tpls])

  // ---------- saving (batched, optimistic, undoable) ----------
  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    const changes = [...pending.current.values()]
    const before = new Map(befores.current)
    pending.current.clear(); befores.current.clear()
    if (!changes.length) return
    setStatus('جاري الحفظ…')
    const { data, error } = await supabase.rpc('roster_save', { p_changes: changes })
    if (error) {
      setErr('ما انحفظ التعديل: ' + errMsg(error))
      setRows((cur) => { const n = { ...cur }; before.forEach((v, k) => { if (v) n[k] = v; else delete n[k] }); return n })
      setStatus(''); return
    }
    undo.current.push(before); if (undo.current.length > 30) undo.current.shift(); setUndoN(undo.current.length)
    setStatus('محفوظ ✓' + (data?.notified ? ` · وصل إشعار لـ ${data.notified} موظف` : '')
      + (data?.past_days ? ` · راجعت بصمات ${data.past_days} يوم فات على الجدول الجديد` + (data.fixed ? ` وتعدّل ${data.fixed} (تأخير / برا الفرع / نسيان بصمة)` : ' وكانت كلها سليمة') : ''))
  }, [])
  const queue = useCallback((list) => {
    setRows((cur) => {
      const n = { ...cur }
      for (const c of list) {
        const k = key(c.employee_id, c.day)
        if (!befores.current.has(k)) befores.current.set(k, cur[k] || null)
        pending.current.set(k, c)
        if (c.delete) delete n[k]
        else n[k] = { employee_id: c.employee_id, day: c.day, kind: c.kind, branch_id: c.kind === 'work' ? c.branch_id : null, start_time: c.kind === 'work' ? c.start_time : null, end_time: c.kind === 'work' ? c.end_time : null, template_id: c.template_id || null, note: c.note ?? cur[k]?.note ?? null, covers_employee_id: c.covers_employee_id || null }
      }
      return n
    })
    setStatus('…'); setErr('')
    clearTimeout(timer.current); timer.current = setTimeout(flush, 700)
  }, [flush])
  useEffect(() => () => { clearTimeout(timer.current) }, [])
  useEffect(() => { const f = () => { if (pending.current.size) flush() }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f) }, [flush])

  const rowToChange = (empId, d, r) => r ? { employee_id: empId, day: d, kind: r.kind, branch_id: r.branch_id, start_time: r.start_time, end_time: r.end_time, template_id: r.template_id, note: r.note, covers_employee_id: r.covers_employee_id } : { employee_id: empId, day: d, delete: true }
  const doUndo = async () => {
    await flush()
    const last = undo.current.pop(); setUndoN(undo.current.length)
    if (!last) return
    const list = [...last.entries()].map(([k, r]) => { const [e, d] = k.split('|'); return rowToChange(e, d, r) })
    setRows((cur) => { const n = { ...cur }; last.forEach((v, k) => { if (v) n[k] = v; else delete n[k] }); return n })
    setStatus('جاري التراجع…')
    const { error } = await supabase.rpc('roster_save', { p_changes: list, p_source: 'undo' })
    setStatus(error ? '' : 'تم التراجع ✓'); if (error) setErr(errMsg(error))
  }

  const changeFor = (emp, d) => {
    if (!tool) return null
    if (tool.type === 'erase') return rows[key(emp.id, d)] ? { employee_id: emp.id, day: d, delete: true } : null
    const br = paintBranch === 'home' ? (rows[key(emp.id, d)]?.branch_id || emp.branch_id) : paintBranch
    if (tool.type === 'custom') return { employee_id: emp.id, day: d, kind: 'work', branch_id: br, start_time: tool.start, end_time: tool.end }
    const t = tool.t
    return t.kind === 'work' ? { employee_id: emp.id, day: d, kind: 'work', template_id: t.id, branch_id: br, start_time: t.start_time, end_time: t.end_time } : { employee_id: emp.id, day: d, kind: t.kind, template_id: t.id }
  }
  const paint = (emp, d) => {
    if (!emp.branch_id && paintBranch === 'home' && (tool?.type === 'custom' || tool?.t?.kind === 'work')) { setErr(`${emp.full_name} ما له فرع في بروفايله. اختار الفرع من "الفرع" فوق.`); return }
    const c = changeFor(emp, d); if (c) queue([c])
  }
  const onCellDown = (e, emp, d) => {
    if (!tool) { setCell({ emp, day: d }); return }
    paint(emp, d)
    if (e.pointerType === 'mouse') painting.current = true
  }
  const onCellEnter = (emp, d) => { if (painting.current && tool) paint(emp, d) }
  useEffect(() => { const up = () => { painting.current = false }; window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up) }, [])

  // ---------- derived ----------
  const leaveOn = useMemo(() => {
    const m = {}
    for (const l of leaves) for (let d = l.start_date; d <= l.end_date && d <= to; d = addDays(d, 1)) m[key(l.employee_id, d)] = l.type || 'إجازة'
    return m
  }, [leaves, to])

  const groups = useMemo(() => {
    const vis = filter === 'all' ? emps : emps.filter((e) => e.branch_id === filter || days.some((d) => rows[key(e.id, d)]?.branch_id === filter))
    const order = [...branches.map((b) => b.id), null]
    return order.map((bid) => ({ bid, list: vis.filter((e) => (e.branch_id || null) === bid) })).filter((g) => g.list.length)
  }, [emps, branches, filter, rows, days])

  const coverage = useMemo(() => {
    const c = {}
    for (const r of Object.values(rows)) if (r.kind === 'work' && r.day >= month && r.day <= to) { const k = r.branch_id + '|' + r.day; c[k] = (c[k] || 0) + 1 }
    const typical = {}
    for (const b of branches) typical[b.id] = median(days.map((d) => c[b.id + '|' + d] || 0))
    return { c, typical }
  }, [rows, branches, days, month, to])

  const empStats = useCallback((e) => {
    let minutes = 0, offs = 0, gaps = 0, streak = 0, maxStreak = 0
    const weeks = {}
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const r = rows[key(e.id, d)]
      if (r?.kind === 'work') { streak++; maxStreak = Math.max(maxStreak, streak) } else if (r) streak = 0
      if (d < month) continue
      if (r?.kind === 'work') { minutes += shiftMin(r); const wk = addDays(d, -wd(d)); weeks[wk] = (weeks[wk] || 0) + shiftMin(r) }
      else if (r) offs++
      else if (!leaveOn[key(e.id, d)]) gaps++
    }
    const overWeek = Object.values(weeks).some((m) => m > MAX_WEEK_MIN)
    return { minutes, offs, gaps, maxStreak, overWeek, warn: maxStreak > MAX_STREAK || overWeek }
  }, [rows, from, to, month, leaveOn])

  const audit = useMemo(() => {
    const out = { gaps: [], streak: [], week: [], low: [], clash: [] }
    for (const [k, lv] of Object.entries(leaveOn)) { const r = rows[k]; if (r?.kind === 'work' && r.day >= month) out.clash.push({ e: emps.find((x) => x.id === r.employee_id), d: r.day, lv }) }
    for (const e of emps) {
      const s = empStats(e)
      if (s.gaps === days.length) continue // not on this roster at all: listed separately
      if (s.gaps) out.gaps.push({ e, n: s.gaps })
      if (s.maxStreak > MAX_STREAK) out.streak.push({ e, n: s.maxStreak })
      if (s.overWeek) out.week.push({ e })
    }
    for (const b of branches) for (const d of days) {
      const n = coverage.c[b.id + '|' + d] || 0, t = coverage.typical[b.id]
      if (t >= 2 && n < Math.ceil(t * 0.75)) out.low.push({ b, d, n, t })
    }
    out.empty = emps.filter((e) => empStats(e).gaps === days.length)
    return out
  }, [emps, branches, days, coverage, empStats, leaveOn, rows, month])

  // ---------- actions ----------
  const copyLast = async () => {
    await flush()
    if (!confirm('ينسخ دوام الشهر اللي فات على هالشهر (الأحد على الأحد…) للأيام الفاضية بس. أكمل؟')) return
    setStatus('جاري النسخ…')
    const { data, error } = await supabase.rpc('roster_copy_month', { p_month: month, p_branch: filter === 'all' ? null : filter })
    if (error) { setErr(errMsg(error)); setStatus(''); return }
    setStatus(`انتسخ ${data?.saved || 0} يوم ✓`); load()
  }
  const exportXlsx = () => {
    const headers = ['الموظف', 'الفرع', ...days.map((d) => `${WD[wd(d)]} ${Number(d.slice(8))}`), 'الساعات', 'أوف']
    const out = []
    for (const g of groups) for (const e of g.list) {
      const s = empStats(e)
      out.push([e.full_name, bmap[e.branch_id]?.name || '', ...days.map((d) => {
        const r = rows[key(e.id, d)]
        if (!r) return leaveOn[key(e.id, d)] ? 'إجازة' : ''
        if (r.kind !== 'work') return KIND_LABEL[r.kind]
        return `${shortTime(r.start_time)}-${shortTime(r.end_time)}` + (r.branch_id !== e.branch_id ? ' ' + (bmap[r.branch_id]?.name || '') : '')
      }), Math.round(s.minutes / 60), s.offs])
    }
    downloadXlsx(`روستر ${month.slice(0, 7)}`, [{ name: month.slice(0, 7), headers, rows: out, widths: [24, 12, ...days.map(() => 9), 8, 6] }])
  }

  const cellView = (e, d) => {
    const r = rows[key(e.id, d)]
    if (!r) {
      const lv = leaveOn[key(e.id, d)]
      if (lv) return { bg: '#FBF3E4', fg: KIND_COLOR.leave, text: 'إج', title: lv }
      return null
    }
    if (r.kind !== 'work') return { bg: KIND_COLOR[r.kind], fg: '#fff', text: r.kind === 'off' ? 'أوف' : r.kind === 'sick' ? 'مرض' : 'إج' }
    const lv = leaveOn[key(e.id, d)]
    const t = tmap[r.template_id]
    const custom = !t || hhmm(t.start_time) !== hhmm(r.start_time) || hhmm(t.end_time) !== hhmm(r.end_time)
    const moved = r.branch_id !== e.branch_id
    return { bg: custom ? '#4A5568' : t.color, fg: '#fff', text: custom || t.name.length > 5 ? `${shortTime(r.start_time)}-${shortTime(r.end_time)}` : t.name, sub: lv ? '⚠ إجازة' : moved ? branchShort(bmap[r.branch_id]?.name) : r.covers_employee_id ? 'بدل' : null, moved, title: lv ? `عنده ${lv} معتمدة هاليوم` : undefined, clash: !!lv }
  }

  if (!can('manage_roster')) return <div className="card empty">هالصفحة لمسؤول الدوام فقط.</div>

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="page-head" style={{ flexWrap: 'wrap', gap: 8 }}>
        <h1>دوام الموظفين</h1>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => setHelp(true)}>؟ شرح وأسئلة</button>
          <div className="seg" style={{ margin: 0 }}>
            <a href="#m" className={view === 'month' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setView('month') }}>الشهر</a>
            <a href="#d" className={view === 'day' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setView('day'); if (day.slice(0, 7) !== month.slice(0, 7)) setDay(month.slice(0, 7) === today.slice(0, 7) ? today : month) }}>اليوم</a>
          </div>
        </div>
      </div>

      {/* month + publish state */}
      <div className="card row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, padding: 12 }}>
        <div className="row" style={{ gap: 4 }}>
          <button className="icon-btn" aria-label="الشهر اللي فات" onClick={async () => { await flush(); setMonth(shiftMonth(month, -1)) }}>›</button>
          <strong style={{ minWidth: 130, textAlign: 'center' }}>{monthName(month)}</strong>
          <button className="icon-btn" aria-label="الشهر الجاي" onClick={async () => { await flush(); setMonth(shiftMonth(month, 1)) }}>‹</button>
        </div>
        {published
          ? <span className="pill ok">منشور للموظفين · البصمة ماشية عليه</span>
          : <span className="pill amber">مسودة · الموظفين ما يشوفونه والبصمة ما تتأثر</span>}
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <button className="btn" onClick={copyLast}><Icon name="refresh" size={16} /> انسخ الشهر اللي فات</button>
          <button className="btn" onClick={doUndo} disabled={!undoN}>↶ تراجع</button>
          <button className="btn" onClick={exportXlsx}><Icon name="download" size={16} /> إكسل</button>
          <button className="btn" onClick={() => setTplSheet(true)}><Icon name="gear" size={16} /> الشفتات</button>
          {!published && <button className="btn primary" onClick={async () => { await flush(); setPublishSheet(true) }}>نشر الجدول</button>}
        </div>
      </div>

      <div className="chips" style={{ overflowX: 'auto', flexWrap: 'nowrap' }}>
        <button className={'chip' + (filter === 'all' ? ' on' : '')} onClick={() => setFilter('all')}>كل الفروع</button>
        {branches.map((b) => <button key={b.id} className={'chip' + (filter === b.id ? ' on' : '')} onClick={() => setFilter(b.id)} style={{ whiteSpace: 'nowrap' }}>{b.name}</button>)}
      </div>

      {err && <div className="error">{err}</div>}
      {loading && <div className="sub">جاري التحميل…</div>}

      {view === 'month' && !loading && <>
        {/* palette */}
        <div className="card roster-palette">
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            <button className={'chip' + (!tool ? ' on' : '')} onClick={() => setTool(null)}>✋ تعديل يوم</button>
            {tpls.map((t) => (
              <button key={t.id} className={'chip' + (tool?.t?.id === t.id ? ' on' : '')} onClick={() => setTool({ type: 'tpl', t })}
                style={{ borderColor: t.color, ...(tool?.t?.id === t.id ? { background: t.color, color: '#fff' } : {}) }}>
                {t.name}{t.kind === 'work' && <span className="ltr" style={{ fontSize: 11, opacity: 0.85 }}> {shortTime(t.start_time)}-{shortTime(t.end_time)}</span>}
              </button>))}
            <CustomTool tool={tool} setTool={setTool} />
            <button className={'chip' + (tool?.type === 'erase' ? ' on' : '')} onClick={() => setTool({ type: 'erase' })}>🧽 مسح</button>
          </div>
          {tool && tool.type !== 'erase' && (tool.type === 'custom' || tool.t?.kind === 'work') && (
            <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              <span className="sub">الفرع:</span>
              <select className="input" style={{ width: 'auto', minHeight: 36 }} value={paintBranch} onChange={(e) => setPaintBranch(e.target.value)}>
                <option value="home">فرع الموظف نفسه</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>)}
          <div className="sub" style={{ marginTop: 6 }}>
            {published && <>تعديل يوم فات يخلّي السيستم يراجع بصماته على الجدول الجديد (التأخير، برا الفرع، نسيان البصمة، الإضافي) لوحده. </>}
            {tool ? 'اضغط على الأيام (أو اسحب بالماوس) عشان تحطه. ' : 'اضغط على أي يوم عشان تعدله أو تحط مريض وتلقى بديل. اضغط على اسم الموظف لنقل الفرع أو تكرار الأسبوع. '}
            <span style={{ fontWeight: 600 }}>{status}</span>
          </div>
        </div>

        <div className="roster-wrap">
          <table className="roster">
            <thead>
              <tr>
                <th className="r-name">الموظف</th>
                {days.map((d) => <th key={d} className={(d === today ? 'r-today ' : '') + (wd(d) === 5 ? 'r-fri' : '')} onClick={() => { setDay(d); setView('day') }} title="عرض اليوم">
                  <div>{WD[wd(d)]}</div><div className="num">{Number(d.slice(8))}</div></th>)}
                <th className="r-sum">ساعات</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <Group key={g.bid || 'none'} g={g} bmap={bmap} days={days} today={today} coverage={coverage} filter={filter}
                  cellView={cellView} onCellDown={onCellDown} onCellEnter={onCellEnter} empStats={empStats} openEmp={setEmpSheet} tool={tool} />
              ))}
            </tbody>
          </table>
        </div>
        <div className="sub">الرقم تحت اسم الفرع = عدد اللي داوموا فيه هاليوم (أحمر = أقل من المعتاد للفرع). الإطار المنقط = يداوم في فرع ثاني. ⚠ = أكثر من {MAX_STREAK} أيام ورا بعض أو أكثر من 48 ساعة بالأسبوع.</div>
      </>}

      {view === 'day' && !loading && (
        <DayView day={day} setDay={setDay} month={month} setMonth={setMonth} rows={rows} emps={emps} emap={emap} branches={branches} filter={filter}
          leaveOn={leaveOn} openCell={(emp, d) => setCell({ emp, day: d })} published={published} />
      )}

      {cell && <CellSheet cell={cell} row={rows[key(cell.emp.id, cell.day)]} tpls={tpls} branches={branches} bmap={bmap} emap={emap}
        leave={leaveOn[key(cell.emp.id, cell.day)]} onClose={() => setCell(null)}
        save={async (list) => { queue(list); await flush() }} />}
      {empSheet && <EmpSheet emp={empSheet} rows={rows} days={days} branches={branches} bmap={bmap} stats={empStats(empSheet)} access={access}
        onClose={() => setEmpSheet(null)} save={async (list) => { queue(list); await flush() }} reload={load} />}
      {help && <RosterHelp onClose={() => setHelp(false)} actions={{
        publish: async () => { await flush(); if (!published) setPublishSheet(true); else setStatus('الشهر ده منشور خلاص ✓') },
        day: () => { setView('day'); if (day.slice(0, 7) !== month.slice(0, 7)) setDay(month.slice(0, 7) === today.slice(0, 7) ? today : month) },
        templates: () => setTplSheet(true), undo: doUndo, export: exportXlsx }} />}
      {tplSheet && <TemplatesSheet tpls={tpls} onClose={() => setTplSheet(false)} reload={load} />}
      {publishSheet && <PublishSheet month={month} audit={audit} days={days} onClose={() => setPublishSheet(false)}
        onDone={(n, past) => { setPublishSheet(false); setStatus(`انتشر الجدول ✓ · وصل إشعار لـ ${n} موظف` + (past ? ` · وراجعت بصمات الأيام اللي فاتت من الشهر على الجدول` : '')); load() }} />}
    </div>
  )
}

function Group({ g, bmap, days, today, coverage, filter, cellView, onCellDown, onCellEnter, empStats, openEmp, tool }) {
  const b = bmap[g.bid]
  const lastPtr = useRef('mouse')
  return <>
    <tr className="r-branch">
      <td className="r-name"><strong>{b?.name || 'بدون فرع'}</strong> <span className="sub">({g.list.length})</span></td>
      {days.map((d) => {
        const n = coverage.c[g.bid + '|' + d] || 0, t = coverage.typical[g.bid] || 0
        const low = t >= 2 && n < Math.ceil(t * 0.75)
        return <td key={d} className={'r-cov' + (low ? ' low' : '') + (d === today ? ' r-today' : '')} title={low ? `أقل من المعتاد (${t})` : ''}>{g.bid ? n || '' : ''}</td>
      })}
      <td />
    </tr>
    {g.list.map((e) => {
      const s = empStats(e)
      return (
        <tr key={e.id}>
          <td className="r-name"><button className="r-emp" onClick={() => openEmp(e)}>
            <span className="r-emp-name">{e.full_name}</span>
            <span className="sub" style={{ fontSize: 11 }}>{[e.job_title, filter !== 'all' && e.branch_id !== filter ? 'من ' + (bmap[e.branch_id]?.name || '') : null].filter(Boolean).join(' · ')}</span>
          </button></td>
          {days.map((d) => {
            const v = cellView(e, d)
            return (
              <td key={d} className={'r-cell' + (d === today ? ' r-today' : '') + (wd(d) === 5 ? ' r-fri' : '') + (tool ? ' painting' : '')}
                onPointerDown={(ev) => { lastPtr.current = ev.pointerType; if (ev.pointerType === 'mouse') { ev.preventDefault(); onCellDown(ev, e, d) } }}
                onClick={(ev) => { if (lastPtr.current !== 'mouse') onCellDown(ev, e, d) }} onPointerEnter={() => onCellEnter(e, d)}>
                {v && <div className={'r-chip' + (v.moved ? ' moved' : '') + (v.clash ? ' clash' : '')} style={{ background: v.bg, color: v.fg }} title={v.title}>
                  <span className="ltr">{v.text}</span>{v.sub && <small>{v.sub}</small>}</div>}
              </td>)
          })}
          <td className="r-sum">{Math.round(s.minutes / 60)}{s.warn && <span title={s.maxStreak > MAX_STREAK ? `${s.maxStreak} أيام ورا بعض بدون راحة` : 'أكثر من 48 ساعة بالأسبوع'} style={{ color: 'var(--red)' }}> ⚠</span>}</td>
        </tr>)
    })}
  </>
}

function CustomTool({ tool, setTool }) {
  const [open, setOpen] = useState(false)
  const [s, setS] = useState('10:00'), [e, setE] = useState('18:00')
  if (!open) return <button className={'chip' + (tool?.type === 'custom' ? ' on' : '')} onClick={() => setOpen(true)}>⏱ {tool?.type === 'custom' ? <span className="ltr">{tool.start}-{tool.end}</span> : 'وقت مخصص'}</button>
  return (
    <span className="row" style={{ gap: 4 }}>
      <input type="time" className="input" style={{ width: 110, minHeight: 36 }} value={s} onChange={(x) => setS(x.target.value)} />
      <input type="time" className="input" style={{ width: 110, minHeight: 36 }} value={e} onChange={(x) => setE(x.target.value)} />
      <button className="btn primary" onClick={() => { setTool({ type: 'custom', start: s, end: e }); setOpen(false) }}>اختار</button>
    </span>)
}

// ---------- one day: edit, mark sick, find a cover ----------
function CellSheet({ cell, row, tpls, branches, bmap, emap, leave, onClose, save }) {
  const { emp, day } = cell
  const [kind, setKind] = useState(row?.kind || 'work')
  const [start, setStart] = useState(hhmm(row?.start_time) || '08:00')
  const [end, setEnd] = useState(hhmm(row?.end_time) || '16:00')
  const [branch, setBranch] = useState(row?.branch_id || emp.branch_id || '')
  const [note, setNote] = useState(row?.note || '')
  const [cover, setCover] = useState(null)   // candidates list
  const [log, setLog] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    supabase.from('roster_log').select('*').eq('employee_id', emp.id).eq('day', day).order('at', { ascending: false }).limit(6).then(({ data }) => setLog(data || []))
  }, [emp.id, day])

  const pickTpl = (t) => { setKind(t.kind); if (t.kind === 'work') { setStart(hhmm(t.start_time)); setEnd(hhmm(t.end_time)) } }
  const tplMatch = tpls.find((t) => t.kind === kind && (kind !== 'work' || (hhmm(t.start_time) === start && hhmm(t.end_time) === end)))
  const thisChange = (k = kind) => ({ employee_id: emp.id, day, kind: k, template_id: k === kind ? tplMatch?.id : tpls.find((t) => t.kind === k)?.id, ...(k === 'work' ? { branch_id: branch, start_time: start, end_time: end } : {}), note })
  const doSave = async (list) => { setBusy(true); setErr(''); try { await save(list); onClose() } catch (e) { setErr(errMsg(e)) } setBusy(false) }

  // the shift that needs covering: this day's work shift (or the one being edited)
  const findCover = async () => {
    setBusy(true); setErr('')
    const s = row?.kind === 'work' ? row : { start_time: start, end_time: end, branch_id: branch }
    const { data, error } = await supabase.rpc('roster_cover_candidates', { p_day: day, p_start: hhmm(s.start_time), p_end: hhmm(s.end_time), p_branch: s.branch_id, p_exclude: emp.id })
    if (error) setErr(errMsg(error)); else setCover({ shift: s, list: data || [] })
    setBusy(false)
  }
  const chooseCover = (c, absentKind) => doSave([
    { employee_id: emp.id, day, kind: absentKind, template_id: tpls.find((t) => t.kind === absentKind)?.id, note },
    { employee_id: c.employee_id, day, kind: 'work', branch_id: cover.shift.branch_id, start_time: hhmm(cover.shift.start_time), end_time: hhmm(cover.shift.end_time), covers_employee_id: emp.id, note: 'بدل ' + emp.full_name },
  ])
  const statusLabel = { off: 'أوف هاليوم', free: 'ما عنده جدول', other_time: 'يداوم بوقت ثاني' }
  const [absent, setAbsent] = useState('sick')

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet form">
        <div className="sheet-head"><div><h2 style={{ fontSize: 18 }}>{emp.full_name}</h2><div className="sub">{dayName(day)}{leave ? ' · عنده ' + leave + ' معتمدة' : ''}</div></div>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>

        {!cover && <>
          <div className="chips">
            {tpls.map((t) => <button key={t.id} type="button" className={'chip' + (tplMatch?.id === t.id ? ' on' : '')} style={{ borderColor: t.color }} onClick={() => pickTpl(t)}>{t.name}</button>)}
          </div>
          {kind === 'work' && <>
            <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="field"><label>من</label><input type="time" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></div>
              <div className="field"><label>إلى</label><input type="time" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
            </div>
            <div className="field"><label>الفرع (يتغير معه لوكيشن البصمة لهاليوم)</label>
              <select className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>
                <option value="" disabled>اختار</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}{b.id === emp.branch_id ? ' (فرعه)' : ''}</option>)}
              </select></div>
          </>}
          <div className="field"><label>ملاحظة (يشوفها الموظف)</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: جرد آخر الشهر" /></div>
          {row?.covers_employee_id && <div className="notice">بدل {emap[row.covers_employee_id]?.full_name || 'موظف'}</div>}
          {err && <div className="error">{err}</div>}
          <button className="btn primary block" disabled={busy || (kind === 'work' && (!branch || !start || !end))} onClick={() => doSave([thisChange()])}>حفظ</button>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12 }}>
            <strong style={{ fontSize: 14 }}>ما راح يجي؟</strong>
            <div className="chips">
              {['sick', 'leave', 'off'].map((k) => <button key={k} type="button" className={'chip' + (absent === k ? ' on' : '')} onClick={() => setAbsent(k)}>{KIND_LABEL[k]}</button>)}
            </div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className="btn" disabled={busy} onClick={findCover}>{KIND_LABEL[absent]} + دوّر لي بديل</button>
              <button className="btn" disabled={busy} onClick={() => doSave([{ employee_id: emp.id, day, kind: absent, template_id: tpls.find((t) => t.kind === absent)?.id, note }])}>{KIND_LABEL[absent]} بدون بديل</button>
            </div>
          </div>
          {row && <button className="btn" disabled={busy} onClick={() => doSave([{ employee_id: emp.id, day, delete: true }])}><Icon name="trash" size={16} /> امسح اليوم</button>}
          {log.length > 0 && <div className="sub" style={{ fontSize: 12 }}>
            <strong>آخر التعديلات:</strong>
            {log.map((l) => <div key={l.id}>{new Date(l.at).toLocaleString('ar-KW', { numberingSystem: 'latn', timeZone: 'Asia/Kuwait', dateStyle: 'short', timeStyle: 'short' })} · {describe(l.before, bmap)} ← {describe(l.after, bmap)}{l.by_employee && emap[l.by_employee] ? ' · ' + emap[l.by_employee].full_name : ''}</div>)}
          </div>}
        </>}

        {cover && <>
          <div className="notice">بديل لـ <strong>{emp.full_name}</strong> · <span className="ltr">{hhmm(cover.shift.start_time)}-{hhmm(cover.shift.end_time)}</span> · {bmap[cover.shift.branch_id]?.name}</div>
          {cover.list.length === 0 && <div className="empty">ما فيه أحد فاضي هاليوم.</div>}
          <div className="list">
            {cover.list.map((c) => (
              <button key={c.employee_id} className="list-item" style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer', textAlign: 'start' }} disabled={busy} onClick={() => chooseCover(c, absent)}>
                <span className="grow"><div style={{ fontWeight: 600 }}>{c.full_name}</div>
                  <div className="sub">{bmap[c.branch_id]?.name || '—'}{c.same_branch ? ' · نفس الفرع' : ''} · هالأسبوع {Math.round(c.week_minutes / 60)} ساعة</div></span>
                <span className={'pill ' + (c.status === 'other_time' ? 'amber' : 'ok')}>{statusLabel[c.status]}</span>
              </button>))}
          </div>
          {err && <div className="error">{err}</div>}
          <button className="btn" onClick={() => setCover(null)}>رجوع</button>
        </>}
      </div>
    </div>)
}
const describe = (r, bmap) => !r ? 'فاضي' : r.kind !== 'work' ? KIND_LABEL[r.kind] : `${hhmm(r.start_time)}-${hhmm(r.end_time)} ${bmap[r.branch_id]?.name || ''}`

// ---------- one employee: move branch, repeat a week, clear ----------
function EmpSheet({ emp, rows, days, branches, bmap, stats, access, onClose, save, reload }) {
  const today = todayKuwait()
  const [toBranch, setToBranch] = useState('')
  const [fromDay, setFromDay] = useState(days.includes(today) ? today : days[0])
  const [alsoProfile, setAlsoProfile] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const canProfile = access.is_owner || (access.permissions || []).includes('manage_employees')

  const run = async (list, okText) => {
    setBusy(true); setMsg(null)
    try { if (list.length) await save(list); setMsg({ ok: true, t: okText }) } catch (e) { setMsg({ ok: false, t: errMsg(e) }) }
    setBusy(false)
  }
  const move = async () => {
    const list = days.filter((d) => d >= fromDay && rows[key(emp.id, d)]?.kind === 'work').map((d) => { const r = rows[key(emp.id, d)]; return { employee_id: emp.id, day: d, kind: 'work', branch_id: toBranch, start_time: hhmm(r.start_time), end_time: hhmm(r.end_time), template_id: r.template_id, note: r.note } })
    await run(list, `انتقل ${list.length} يوم دوام لفرع ${bmap[toBranch]?.name}`)
    if (alsoProfile) {
      const { error } = await supabase.from('employees').update({ branch_id: toBranch }).eq('id', emp.id)
      if (error) setMsg({ ok: false, t: 'الروستر انحفظ، بس فرعه بالبروفايل ما تغير: ' + errMsg(error) }); else reload()
    }
  }
  // repeat the first full week (Sun..Sat) that has entries over the rest of the month
  const repeatWeek = async () => {
    const first = days.find((d) => wd(d) === 0) || days[0]
    const src = Array.from({ length: 7 }, (_, i) => addDays(first, i))
    const list = []
    for (const d of days) {
      if (d < addDays(first, 7)) continue
      const s = src[wd(d)]; const r = rows[key(emp.id, s)]
      if (!r || rows[key(emp.id, d)]) continue
      list.push({ employee_id: emp.id, day: d, kind: r.kind, branch_id: r.branch_id, start_time: hhmm(r.start_time), end_time: hhmm(r.end_time), template_id: r.template_id })
    }
    await run(list, list.length ? `تكرر الأسبوع على ${list.length} يوم فاضي` : 'ما فيه أيام فاضية بعد الأسبوع الأول (أو الأسبوع الأول فاضي)')
  }
  const clear = async () => {
    if (!confirm(`يمسح كل أيام ${emp.full_name} في هالشهر. أكمل؟`)) return
    const list = days.filter((d) => rows[key(emp.id, d)]).map((d) => ({ employee_id: emp.id, day: d, delete: true }))
    await run(list, `انمسح ${list.length} يوم`)
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet form">
        <div className="sheet-head"><div><h2 style={{ fontSize: 18 }}>{emp.full_name}</h2><div className="sub">{[emp.job_title, bmap[emp.branch_id]?.name].filter(Boolean).join(' · ')}{!emp.has_login ? ' · ما فعّل حسابه (ما يوصله إشعار)' : ''}</div></div>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
          <div className="card stat" style={{ padding: 10, textAlign: 'center' }}><div className="label">ساعات الشهر</div><strong>{Math.round(stats.minutes / 60)}</strong></div>
          <div className="card stat" style={{ padding: 10, textAlign: 'center' }}><div className="label">أوف/إجازة</div><strong>{stats.offs}</strong></div>
          <div className="card stat" style={{ padding: 10, textAlign: 'center' }}><div className="label">أيام فاضية</div><strong>{stats.gaps}</strong></div>
        </div>
        {stats.maxStreak > MAX_STREAK && <div className="warn">يداوم {stats.maxStreak} أيام ورا بعض بدون راحة.</div>}
        {stats.overWeek && <div className="warn">فيه أسبوع أكثر من 48 ساعة.</div>}

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12 }}>
          <strong style={{ fontSize: 14 }}>نقل لفرع ثاني</strong>
          <select className="input" value={toBranch} onChange={(e) => setToBranch(e.target.value)}>
            <option value="">اختار الفرع</option>
            {branches.filter((b) => b.id !== emp.branch_id).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <div className="field"><label>من تاريخ (لآخر الشهر) — تقدر تختار يوم فات، والسيستم يعدّل بصماته من وقتها</label><input type="date" className="input" value={fromDay} min={days[0]} max={days[days.length - 1]} onChange={(e) => setFromDay(e.target.value)} /></div>
          {canProfile && <label className="check"><input type="checkbox" checked={alsoProfile} onChange={(e) => setAlsoProfile(e.target.checked)} /> وخلّه فرعه الأساسي في البروفايل (نقل دائم)</label>}
          <button className="btn primary" disabled={busy || !toBranch} onClick={move}>انقل</button>
        </div>
        <button className="btn" disabled={busy} onClick={repeatWeek}>كرّر أول أسبوع على باقي الشهر (للأيام الفاضية)</button>
        <button className="btn" disabled={busy} onClick={clear}><Icon name="trash" size={16} /> امسح شهره</button>
        {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}
      </div>
    </div>)
}

// ---------- shift templates ----------
function TemplatesSheet({ tpls, onClose, reload }) {
  const [edit, setEdit] = useState(null)
  const [err, setErr] = useState('')
  const save = async (e) => {
    e.preventDefault(); setErr('')
    const row = { name: edit.name.trim(), kind: edit.kind, start_time: edit.kind === 'work' ? edit.start_time : null, end_time: edit.kind === 'work' ? edit.end_time : null, color: edit.color, sort_order: Number(edit.sort_order) || 0 }
    const { error } = edit.id ? await supabase.from('roster_templates').update(row).eq('id', edit.id) : await supabase.from('roster_templates').insert(row)
    if (error) setErr(errMsg(error)); else { setEdit(null); reload() }
  }
  const hide = async (t) => { if (!confirm(`تخفي شفت "${t.name}"؟ الأيام المحطوط فيها تبقى مثل ما هي.`)) return; await supabase.from('roster_templates').update({ active: false }).eq('id', t.id); reload() }
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet form">
        <div className="sheet-head"><h2 style={{ fontSize: 18 }}>الشفتات</h2><button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        {!edit && <>
          <div className="list">
            {tpls.map((t) => (
              <div key={t.id} className="list-item">
                <span style={{ width: 14, height: 14, borderRadius: 4, background: t.color, display: 'inline-block' }} />
                <span className="grow"><strong>{t.name}</strong> <span className="sub ltr">{t.kind === 'work' ? `${hhmm(t.start_time)}-${hhmm(t.end_time)}` : KIND_LABEL[t.kind]}</span></span>
                <button className="btn" onClick={() => setEdit({ ...t, start_time: hhmm(t.start_time), end_time: hhmm(t.end_time) })}>تعديل</button>
                <button className="icon-btn" aria-label="إخفاء" onClick={() => hide(t)}><Icon name="trash" size={16} /></button>
              </div>))}
          </div>
          <button className="btn primary" onClick={() => setEdit({ name: '', kind: 'work', start_time: '09:00', end_time: '17:00', color: '#0F766E', sort_order: tpls.length + 1 })}><Icon name="plus" size={16} /> شفت جديد</button>
          <div className="sub">مثلاً: "سبليت" ١١-٣، "سهرة" ٦-٢، "توصيل" للسواقين. تعديل وقت شفت ما يغير الأيام اللي انحطت قبل.</div>
        </>}
        {edit && <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="field"><label>الاسم</label><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></div>
          <div className="chips">{Object.entries(KIND_LABEL).map(([k, l]) => <button type="button" key={k} className={'chip' + (edit.kind === k ? ' on' : '')} onClick={() => setEdit({ ...edit, kind: k })}>{l}</button>)}</div>
          {edit.kind === 'work' && <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="field"><label>من</label><input type="time" className="input" value={edit.start_time} onChange={(e) => setEdit({ ...edit, start_time: e.target.value })} required /></div>
            <div className="field"><label>إلى</label><input type="time" className="input" value={edit.end_time} onChange={(e) => setEdit({ ...edit, end_time: e.target.value })} required /></div>
          </div>}
          <div className="field"><label>اللون</label><input type="color" className="input" style={{ height: 44 }} value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></div>
          {err && <div className="error">{err}</div>}
          <div className="row"><button className="btn primary">حفظ</button><button type="button" className="btn" onClick={() => setEdit(null)}>إلغاء</button></div>
        </form>}
      </div>
    </div>)
}

// ---------- publish with a final check ----------
function PublishSheet({ month, audit, days, onClose, onDone }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const go = async () => {
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('roster_publish', { p_month: month })
    if (error) { setErr(errMsg(error)); setBusy(false); return }
    onDone(data?.notified || 0, data?.past_days || 0)
  }
  const clean = !audit.gaps.length && !audit.streak.length && !audit.week.length && !audit.low.length && !audit.clash.length
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet form">
        <div className="sheet-head"><h2 style={{ fontSize: 18 }}>نشر جدول {monthName(month)}</h2><button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        <div className="notice">بعد النشر: كل موظف يوصله إشعار ويشوف أيامه، والبصمة (الفرع ولوكيشن الـGPS ووقت البداية والأوف) تمشي على الجدول. أي تعديل بعدها يوصل إشعار للموظف المتغير بس.</div>
        <strong>مراجعة قبل النشر</strong>
        {clean && <div className="notice" style={{ background: 'var(--ok-bg)', color: 'var(--ok)' }}>كل شي تمام ✓</div>}
        {audit.clash.length > 0 && <div className="error" style={{ flexDirection: 'column', alignItems: 'stretch' }}><strong>دوام في يوم إجازة معتمدة</strong>
          <span>{audit.clash.slice(0, 12).map((x) => `${x.e?.full_name || ''} ${Number(x.d.slice(8))}/${Number(x.d.slice(5, 7))}`).join('، ')}</span></div>}
        {audit.gaps.length > 0 && <div className="warn" style={{ flexDirection: 'column', alignItems: 'stretch' }}><strong>أيام فاضية ({audit.gaps.length} موظف)</strong>
          <span>{audit.gaps.slice(0, 12).map((x) => `${x.e.full_name} (${x.n})`).join('، ')}{audit.gaps.length > 12 ? '…' : ''}</span>
          <span className="sub">اليوم الفاضي يمشي على بروفايل الموظف القديم.</span></div>}
        {audit.streak.length > 0 && <div className="warn" style={{ flexDirection: 'column', alignItems: 'stretch' }}><strong>بدون يوم راحة أكثر من {MAX_STREAK} أيام</strong><span>{audit.streak.map((x) => `${x.e.full_name} (${x.n})`).join('، ')}</span></div>}
        {audit.week.length > 0 && <div className="warn" style={{ flexDirection: 'column', alignItems: 'stretch' }}><strong>أكثر من 48 ساعة بالأسبوع</strong><span>{audit.week.map((x) => x.e.full_name).join('، ')}</span></div>}
        {audit.low.length > 0 && <div className="warn" style={{ flexDirection: 'column', alignItems: 'stretch' }}><strong>أيام الفرع فيها أقل من المعتاد</strong>
          <span>{audit.low.slice(0, 10).map((x) => `${x.b.name} ${Number(x.d.slice(8))}/${Number(x.d.slice(5, 7))} (${x.n} بدل ${x.t})`).join('، ')}{audit.low.length > 10 ? '…' : ''}</span></div>}
        {audit.empty.length > 0 && <div className="sub">مو في الجدول أبداً ({audit.empty.length}): {audit.empty.slice(0, 15).map((e) => e.full_name).join('، ')}{audit.empty.length > 15 ? '…' : ''} — يمشون على بروفايلهم.</div>}
        {err && <div className="error">{err}</div>}
        <button className="btn primary block" disabled={busy} onClick={go}>{busy ? 'لحظة…' : clean ? 'نشر' : 'نشر رغم الملاحظات'}</button>
        <div className="sub">{days.length} يوم.</div>
      </div>
    </div>)
}

// ---------- day view: who is on, hour by hour, per branch ----------
function DayView({ day, setDay, month, setMonth, rows, emps, emap, branches, filter, leaveOn, openCell, published }) {
  const go = (n) => { const d = addDays(day, n); setDay(d); if (d.slice(0, 7) !== month.slice(0, 7)) setMonth(d.slice(0, 7) + '-01') }
  const list = Object.values(rows).filter((r) => r.day === day)
  const shown = branches.filter((b) => filter === 'all' || b.id === filter)
  const absent = list.filter((r) => r.kind !== 'work')
  const planned = new Set(list.map((r) => r.employee_id))
  const unplanned = emps.filter((e) => !planned.has(e.id) && !leaveOn[key(e.id, day)] && (filter === 'all' || e.branch_id === filter))
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="card row" style={{ justifyContent: 'space-between', padding: 10 }}>
        <button className="icon-btn" aria-label="اليوم اللي قبل" onClick={() => go(-1)}>›</button>
        <strong>{dayName(day)}</strong>
        <button className="icon-btn" aria-label="اليوم اللي بعد" onClick={() => go(1)}>‹</button>
      </div>
      {!published && <div className="sub">الشهر مسودة.</div>}
      {shown.map((b) => {
        const on = list.filter((r) => r.kind === 'work' && r.branch_id === b.id).sort((x, y) => toMin(x.start_time) - toMin(y.start_time))
        const hours = Array.from({ length: 24 }, (_, h) => on.filter((r) => { const s = toMin(r.start_time), e = s + shiftMin(r); const m = h * 60 + 30; return (m >= s && m < e) || (m + 1440 >= s && m + 1440 < e) }).length)
        const peak = Math.max(1, ...hours)
        return (
          <div key={b.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}><strong>{b.name}</strong><span className="sub">{on.length} موظف</span></div>
            <div className="dv-hours ltr">{hours.map((n, h) => <div key={h} title={`${h}:00 — ${n}`} style={{ height: 6 + (n / peak) * 26, background: n ? 'var(--green)' : 'var(--line)', opacity: n ? 0.35 + 0.65 * (n / peak) : 1 }}><span>{n || ''}</span></div>)}</div>
            <div className="dv-axis ltr">{[0, 6, 12, 18, 24].map((h) => <span key={h}>{h}</span>)}</div>
            {on.length === 0 && <div className="sub">ما فيه أحد بالجدول هاليوم.</div>}
            {on.map((r) => {
              const e = emap[r.employee_id]; const s = toMin(r.start_time), len = shiftMin(r)
              const parts = s + len > 1440 ? [[s, 1440 - s], [0, s + len - 1440]] : [[s, len]]
              return (
                <button key={r.employee_id} className="dv-row" onClick={() => e && openCell(e, day)}>
                  <span className="dv-name">{e?.full_name || '—'}{e && e.branch_id !== b.id ? ' ↩' : ''}{r.covers_employee_id ? ' · بدل ' + (emap[r.covers_employee_id]?.full_name || '') : ''}</span>
                  <span className="dv-track ltr">{parts.map(([a, l], i) => <span key={i} className="dv-bar" style={{ left: (a / 1440 * 100) + '%', width: (l / 1440 * 100) + '%' }}>{i === 0 ? `${shortTime(r.start_time)}-${shortTime(r.end_time)}` : ''}</span>)}</span>
                </button>)
            })}
          </div>)
      })}
      {absent.length > 0 && <div className="card"><strong>مو داوم هاليوم</strong>
        <div className="chips" style={{ marginTop: 8 }}>{absent.filter((r) => filter === 'all' || emap[r.employee_id]?.branch_id === filter).map((r) => (
          <button key={r.employee_id} className="chip" onClick={() => emap[r.employee_id] && openCell(emap[r.employee_id], day)} style={{ borderColor: KIND_COLOR[r.kind] }}>{emap[r.employee_id]?.full_name} · {KIND_LABEL[r.kind]}</button>))}</div></div>}
      {published && unplanned.length > 0 && <div className="card"><strong>بدون جدول هاليوم ({unplanned.length})</strong>
        <div className="sub" style={{ marginTop: 6 }}>{unplanned.map((e) => e.full_name).join('، ')}</div></div>}
    </div>)
}

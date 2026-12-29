import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, errMsg, fmtDate } from '../../lib/supabase'
import { useAccess } from '../../lib/access.jsx'
import Icon from '../../components/Icon.jsx'
import LegalForms from './LegalForms.jsx'
import LegalResignations from './LegalResignations.jsx'
import LegalLawyers from './LegalLawyers.jsx'
import { legalAccess, BOX, STATUS, RISK, ROLE, kd, daysTo, days, uploadLegalFile, pasteLegalText, readLegalFile, aiError, unreadLegalFiles, sameLegalFiles } from '../../lib/legal'

// «الشؤون القانونية» — owners write; legal_view reads, legal_forms fills and prints forms. The list: totals, the next dates, the smart upload, one card per case.
export default function Legal() {
  const { access } = useAccess()
  const nav = useNavigate()
  const [cases, setCases] = useState(null)
  const [reminders, setReminders] = useState([])
  const [err, setErr] = useState('')
  const [filter, setFilter] = useState('')
  const [sp, setSp] = useSearchParams()
  const la = legalAccess(access)
  const ro = la.readOnly
  const tab = !la.view ? 'forms' : (sp.get('tab') || 'cases')
  const [pending, setPending] = useState(0)
  const load = useCallback(async () => {
    const [{ data, error }, { data: rem }] = await Promise.all([
      supabase.from('legal_case_cards').select('*').order('next_hearing', { ascending: true, nullsFirst: false }),
      supabase.from('legal_reminders').select('id,case_id,due_date,title,confirmed,from_ai').eq('done', false)
        .gte('due_date', new Date().toISOString().slice(0, 10)).order('due_date').limit(8),
    ])
    if (error) setErr(errMsg(error))
    setCases(data || [])
    setReminders(rem || [])
    const { count } = await supabase.from('resignations').select('id', { count: 'exact', head: true }).eq('status', 'pending')
    setPending(count || 0)
  }, [])
  useEffect(() => { load() }, [load])

  const open = useMemo(() => (cases || []).filter((c) => c.status !== 'closed'), [cases])
  const totals = useMemo(() => ({
    open: open.length,
    against: open.filter((c) => c.our_role !== 'plaintiff').reduce((a, c) => a + Number(c.claimed_amount || 0), 0),
    likely: open.reduce((a, c) => a + Number(c.likely_amount || 0), 0),
    fees: (cases || []).reduce((a, c) => a + Number(c.fees_paid || 0), 0),
    review: (cases || []).filter((c) => c.needs_review).length,
  }), [open, cases])
  // boxes: each open case sits in its box; every closed case sits in «المقفلة» only
  const boxes = useMemo(() => {
    const n = Object.fromEntries(Object.keys(BOX).map((k) => [k, 0]))
    let closed = 0
    for (const c of cases || []) { if (c.status === 'closed') closed++; else n[c.box || 'other']++ }
    return { n, closed }
  }, [cases])
  const shown = (cases || []).filter((c) => filter === '' ? false : filter === 'closed' ? c.status === 'closed' : filter === 'all' ? true : c.status !== 'closed' && (c.box || 'other') === filter)
  const boxName = filter === 'closed' ? 'القضايا المقفلة' : filter === 'all' ? 'كل القضايا' : BOX[filter]
  const title = (id) => cases?.find((c) => c.id === id)?.title || 'قضية'

  if (!la.any) return <div className="empty">هذا القسم ما هو ضمن صلاحياتك.</div>

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="page-head">
        <div>
          <h1>الشؤون القانونية</h1>
          <div className="sub">{ro ? 'مشاهدة وطباعة · التعديل للملاك' : 'للملاك ومن عنده الصلاحية'} · كل قضية بملفاتها ومواعيدها وتحليل مجلس الخبراء. التحليل يساعد المحامي وما يغني عنه.</div>
        </div>
      </div>
      {err && <div className="error">{err}</div>}

      <div className="seg no-print" role="tablist">
        {[['cases', 'القضايا'], ['lawyers', 'المحامين'], ['forms', 'النماذج'], ['resign', 'الاستقالات']].filter(([k]) => (k === 'forms' ? la.forms : la.view)).map(([k, l]) => (
          <a key={k} href="#" className={tab === k ? 'on' : ''} onClick={(e) => { e.preventDefault(); setSp(k === 'cases' ? {} : { tab: k }) }}>{l}{k === 'resign' && pending ? <span className="badge">{pending}</span> : null}</a>
        ))}
      </div>
      {tab === 'lawyers' && <LegalLawyers me={access.employee.id} ro={ro} />}
      {tab === 'forms' && la.forms && <LegalForms me={access.employee.id} ro={ro} />}
      {tab === 'resign' && <LegalResignations me={access.employee.id} ro={ro} canForms={la.forms} />}
      {tab === 'cases' && <>
      <div className="grid stats">
        <div className="card stat primary"><div className="label">قضايا مفتوحة</div><div className="value">{totals.open}</div></div>
        <div className="card stat red"><div className="label">المطالب علينا</div><div className="value" style={{ fontSize: 22 }}>{kd(totals.against)}</div></div>
        <div className="card stat"><div className="label">تقديرنا لو خسرنا (تقدير)</div><div className="value" style={{ fontSize: 22 }}>{kd(totals.likely)}</div></div>
        <div className="card stat"><div className="label">أتعاب مدفوعة</div><div className="value" style={{ fontSize: 22 }}>{kd(totals.fees)}</div></div>
      </div>

      {!ro && <SmartUpload employeeId={access.employee.id} onDone={load} caseTitle={title} />}

      {totals.review > 0 && <div className="warn"><Icon name="warn" /> {totals.review} قضية فتحها الذكاء من ورقة: افتحها وتأكد من تفاصيلها.</div>}

      {reminders.length > 0 && (
        <div className="card">
          <div style={{ fontWeight: 600, marginBottom: 8 }}>المواعيد الجاية</div>
          <div className="list">
            {reminders.map((r) => {
              const d = daysTo(r.due_date)
              return (
                <Link key={r.id} to={`/legal/${r.case_id}`} className="list-item" style={{ color: 'inherit', textDecoration: 'none' }}>
                  <span className={`pill ${d <= 2 ? 'red' : d <= 7 ? 'amber' : 'gray'}`}>{d === 0 ? 'اليوم' : d === 1 ? 'باچر' : `بعد ${days(d)}`}</span>
                  <span className="grow">{r.title}<div className="sub">{title(r.case_id)} · {fmtDate(r.due_date)}</div></span>
                  {!r.confirmed && <span className="pill amber">للتأكيد</span>}
                </Link>
              )
            })}
          </div>
        </div>
      )}

      {filter === '' ? (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
          {Object.entries(BOX).filter(([k]) => k !== 'other' || boxes.n.other > 0).map(([k, l]) => (
            <button key={k} type="button" className="card" style={{ textAlign: 'start', cursor: 'pointer', display: 'grid', gap: 4, opacity: boxes.n[k] ? 1 : 0.6 }} onClick={() => setFilter(k)}>
              <b style={{ fontSize: 17 }}>{l}</b><span className="sub">{boxes.n[k] ? `${boxes.n[k]} قضية مفتوحة` : 'ما فيها قضايا'}</span>
            </button>
          ))}
          <button type="button" className="card" style={{ textAlign: 'start', cursor: 'pointer', display: 'grid', gap: 4, background: 'var(--surface-2, #f3f4f6)' }} onClick={() => setFilter('closed')}>
            <b style={{ fontSize: 17 }}>القضايا المقفلة</b><span className="sub">{boxes.closed ? `${boxes.closed} قضية` : 'ما فيها قضايا'}</span>
          </button>
        </div>
      ) : (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="chip" onClick={() => setFilter('')}>→ الخانات</button>
          <b className="grow" style={{ fontSize: 18 }}>{boxName}</b>
        </div>
      )}

      <div className="chips" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {filter !== 'all' && <button type="button" className="chip" onClick={() => setFilter('all')}>كل القضايا</button>}
        {!ro && <button type="button" className="chip" onClick={async () => {
          const box = filter && !['all', 'closed'].includes(filter) ? filter : 'other'
          const { data, error } = await supabase.from('legal_cases').insert({ title: 'قضية جديدة', box, created_by: access.employee.id, status: 'pre' }).select('id').single()
          if (error) return setErr(errMsg(error))
          nav(`/legal/${data.id}?edit=1`)
        }}><Icon name="plus" size={16} /> قضية يدوي</button>}
      </div>

      {filter !== '' && (cases === null ? <div className="center"><div className="spinner" /></div> : shown.length === 0 ? (
        <div className="empty">ما في قضايا في هالخانة لين الحين.</div>
      ) : (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))' }}>
          {shown.map((c) => <CaseCard key={c.id} c={c} />)}
        </div>
      ))}
      </>}
    </div>
  )
}

function CaseCard({ c }) {
  const d = daysTo(c.next_hearing)
  const risk = RISK[c.risk]
  return (
    <Link to={`/legal/${c.id}`} className="card" style={{ color: 'inherit', textDecoration: 'none', display: 'flex', flexDirection: 'column', gap: 8, borderInlineStart: `4px solid ${c.risk === 'high' ? 'var(--red)' : c.risk === 'medium' ? '#D97706' : c.risk === 'low' ? 'var(--ok)' : 'var(--line)'}` }}>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        <span className="pill blue">{BOX[c.box] || BOX.other}</span>
        <span className="pill gray">{STATUS[c.status]}</span>
        {risk && <span className={`pill ${risk[0]}`}>{risk[1]}</span>}
        {c.needs_review && <span className="pill amber">راجع التفاصيل</span>}
      </div>
      <div style={{ fontWeight: 600, fontSize: 16 }}>{c.title}</div>
      <div className="sub">{[c.case_number && `رقم ${c.case_number}`, c.court, c.opponent && `ضد/من: ${c.opponent}`, c.our_role && ROLE[c.our_role]].filter(Boolean).join(' · ') || 'التفاصيل ناقصة'}</div>
      {c.employee_name && <div className="sub">الموظف: {c.employee_name}</div>}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 'auto' }}>
        <span className="sub">{c.claimed_amount ? `المطلوب ${kd(c.claimed_amount)}` : ''}</span>
        {c.next_hearing && <span className={`pill ${d !== null && d <= 3 ? 'red' : 'blue'}`}>الجلسة {fmtDate(c.next_hearing)}</span>}
      </div>
      <div className="sub">📎 {c.files_count} · 💬 {c.comments_count}{c.analysed_at ? ` · آخر تحليل ${fmtDate(c.analysed_at)}` : ' · ما انحلّلت'}</div>
    </Link>
  )
}

// Drop 5, 6, 7 papers at once (or paste a chat): each is saved privately, read by the AI and sorted into its case.
export function SmartUpload({ employeeId, caseId, onDone, caseTitle }) {
  const input = useRef(null)
  const [items, setItems] = useState([])
  const [busy, setBusy] = useState(false)
  const [paste, setPaste] = useState(null)
  const [over, setOver] = useState(false)
  const set = (i, p) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...p } : x)))

  // papers already saved but not sorted (a failed or interrupted reading): shown with «أعد القراءة», never uploaded twice
  useEffect(() => {
    if (caseId) return
    unreadLegalFiles().then((rows) => setItems((xs) => xs.length ? xs : rows.map((r) => ({
      id: r.id, name: r.file_name || 'ورقة', size: r.size_bytes, bad: true,
      state: r.ai_status === 'reading' ? 'القراءة ما كملت. الملف محفوظ، اضغط «أعد القراءة».' : aiError(r.ai_error),
    }))))
  }, [caseId])

  const readOne = async (i, id) => {
    set(i, { id, state: 'يقرأ… (الملف الكبير ياخذ دقيقة أو دقيقتين)', bad: false })
    const r = await readLegalFile(id)
    if (!r.ok) set(i, { state: aiError(r.error), bad: true })
    else if (r.already) set(i, { state: `هذي الورقة موجودة من قبل في: ${caseTitle?.(r.case_id) || 'القضية'}`, link: r.case_id, bad: false, done: true })
    else set(i, { state: r.opened ? 'فتح قضية جديدة' : `انضاف: ${caseTitle?.(r.case_id) || 'القضية'}`, note: r.summary, link: r.case_id, bad: false, done: true,
      extra: [r.events && `${r.events} حدث`, r.reminders && `${r.reminders} تذكير للتأكيد`].filter(Boolean).join(' · ') })
  }

  const retry = async (i) => {
    if (busy) return
    setBusy(true)
    try { await readOne(i, items[i].id) } catch (e) { set(i, { state: errMsg(e), bad: true }) }
    setBusy(false)
    onDone?.()
  }

  const run = async (entries) => {
    if (!entries.length) return
    setBusy(true)
    const batchId = crypto.randomUUID()
    const start = items.length
    setItems((xs) => [...xs, ...entries.map((e) => ({ name: e.name, state: 'رفع…' }))])
    const waiting = await sameLegalFiles(entries.filter((e) => e.file).map((e) => e.file.name))
    for (let k = 0; k < entries.length; k++) {
      const i = start + k
      try {
        const f = entries[k].file
        // the same paper uploaded again → use the stored copy (read it if it was never read), no second copy, no repeated dates
        const same = f && waiting.find((w) => w.file_name === f.name && (!/pdf/i.test(f.type) || Number(w.size_bytes) === f.size) && (!caseId || !w.case_id || w.case_id === caseId))
        const row = same || (entries[k].text
          ? await pasteLegalText(entries[k].text, { batchId, caseId, employeeId })
          : await uploadLegalFile(f, { batchId, caseId, employeeId }))
        await readOne(i, row.id)
      } catch (e) { set(i, { state: errMsg(e), bad: true }) }
    }
    setBusy(false)
    onDone?.()
  }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div
        className={'drop card' + (over ? ' on' : '')}
        onClick={() => !busy && input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) run([...e.dataTransfer.files].map((file) => ({ file, name: file.name }))) }}
      >
        <Icon name="download" size={28} />
        <div className="grow">
          <div style={{ fontWeight: 600 }}>رفع ذكي: ارفع كل الأوراق مرة وحدة</div>
          <div className="sub">صحف دعوى، أحكام، محاضر جلسات، تقارير خبير، صور محادثات المحامي، فواتير الأتعاب. النظام يعرف كل ورقة لأي قضية، ويطلع المواعيد.</div>
        </div>
        {busy && <div className="spinner" />}
      </div>
      <input ref={input} type="file" multiple hidden accept="image/*,application/pdf,text/plain,.txt"
        onChange={(e) => { run([...e.target.files].map((file) => ({ file, name: file.name }))); e.target.value = '' }} />
      {paste === null
        ? <button type="button" className="btn" disabled={busy} onClick={() => setPaste('')}><Icon name="chat" /> لصق محادثة المحامي (نص)</button>
        : (
          <div className="grid" style={{ gap: 8 }}>
            <textarea className="input" style={{ height: "auto", padding: 12 }} rows={6} placeholder="الصق هني كلام المحادثة مع المحامية (من الواتساب: تصدير الدردشة، أو نسخ الرسائل)" value={paste} onChange={(e) => setPaste(e.target.value)} />
            <div className="row">
              <button type="button" className="btn primary" disabled={busy || paste.trim().length < 10} onClick={() => { const t = paste; setPaste(null); run([{ text: t, name: 'محادثة ملصوقة' }]) }}>اقرأها ورتّبها</button>
              <button type="button" className="btn" onClick={() => setPaste(null)}>إلغاء</button>
            </div>
          </div>
        )}
      {items.length > 0 && (
        <div className="list">
          {items.map((x, i) => (
            <div key={i} className="list-item" style={{ alignItems: 'flex-start' }}>
              <Icon name={x.bad ? 'warn' : x.link ? 'check' : 'doc'} />
              <div className="grow">
                <div style={{ fontWeight: 500 }}>{x.name}</div>
                <div className="sub" style={{ color: x.bad ? 'var(--red)' : undefined }}>{x.state}{x.extra ? ` · ${x.extra}` : ''}</div>
                {x.note && <div className="sub">{x.note}</div>}
              </div>
              {x.link && !caseId && <Link className="chip" to={`/legal/${x.link}`}>افتح</Link>}
              {x.bad && x.id && <button type="button" className="chip" disabled={busy} onClick={() => retry(i)}>أعد القراءة</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase, errMsg, fmtDate } from '../../lib/supabase'
import { useAccess } from '../../lib/access.jsx'
import Icon from '../../components/Icon.jsx'
import { legalAccess, AREA, BOX, STATUS, FLOW, ROLE, KIND, EVENT, LEVEL, RISK, kd, daysTo, days, runCouncil, aiError, openLegalFile, deleteLegalFile } from '../../lib/legal'
import { SmartUpload } from './Legal.jsx'

const ta = { height: 'auto', padding: 12 }

// One case: details, status line, the experts' council, timeline, reminders, papers, owners' comments, fees, lessons.
export default function LegalCase() {
  const { id } = useParams()
  const [sp] = useSearchParams()
  const { access } = useAccess()
  const me = access?.employee?.id
  const [c, setC] = useState(null)
  const [files, setFiles] = useState([])
  const [events, setEvents] = useState([])
  const [rems, setRems] = useState([])
  const [comments, setComments] = useState([])
  const [pays, setPays] = useState([])
  const [analysis, setAnalysis] = useState(null)
  const [names, setNames] = useState({})
  const [notes, setNotes] = useState([])
  const [owners, setOwners] = useState([])
  const [lawyers, setLawyers] = useState([])
  const [err, setErr] = useState('')
  const ro = !access?.is_owner // legal_view: read everything, change nothing (the database enforces it too)
  const [edit, setEdit] = useState(sp.get('edit') === '1')
  const [council, setCouncil] = useState('')
  const [tab, setTab] = useState('notes')

  const load = useCallback(async () => {
    const q = (t) => supabase.from(t).select('*').eq('case_id', id)
    const [a, b, d, e, f, g, h, n, o, l] = await Promise.all([
      supabase.from('legal_case_cards').select('*').eq('id', id).maybeSingle(),
      q('legal_files').order('doc_date', { ascending: false, nullsFirst: false }),
      q('legal_events').order('event_date', { ascending: true, nullsFirst: false }),
      q('legal_reminders').order('due_date'),
      q('legal_comments').order('created_at'),
      q('legal_payments').order('paid_on', { ascending: false }),
      q('legal_analyses').order('created_at', { ascending: false }).limit(1),
      q('legal_owner_notes'),
      supabase.rpc('legal_owners'),
      supabase.from('legal_lawyers').select('id,name,office,phone').order('name'),
    ])
    if (a.error) setErr(errMsg(a.error))
    setC(a.data || false); setFiles(b.data || []); setEvents(d.data || []); setRems(e.data || []); setComments(f.data || []); setPays(g.data || [])
    setAnalysis(h.data?.[0] || null)
    setNotes(n.data || []); setOwners(o.data || []); setLawyers(l.data || [])
    const ids = [...new Set((f.data || []).map((x) => x.author))]
    if (ids.length) {
      const { data } = await supabase.from('employees').select('id,full_name').in('id', ids)
      setNames(Object.fromEntries((data || []).map((x) => [x.id, x.full_name])))
    }
  }, [id])
  useEffect(() => { load() }, [load])

  const save = async (patch) => {
    const { error } = await supabase.from('legal_cases').update(patch).eq('id', id)
    if (error) return setErr(errMsg(error))
    load()
  }
  const meet = async () => {
    setCouncil('المجلس مجتمع ويقرأ الملف كامل… (دقيقة أو دقيقتين)')
    const r = await runCouncil(id)
    setCouncil(r.ok ? '' : aiError(r.error))
    load()
  }

  if (!legalAccess(access).view) return <div className="empty">هذا القسم ما هو ضمن صلاحياتك.</div>
  if (c === null) return <div className="center"><div className="spinner" /></div>
  if (c === false) return <div className="empty">القضية مو موجودة. <Link to="/legal">رجوع</Link></div>
  const step = FLOW.indexOf(c.status)

  return (
    <div className="grid" style={{ gap: 16 }}>
      <Link to="/legal" className="sub" style={{ textDecoration: 'none' }}>→ الشؤون القانونية</Link>
      {err && <div className="error">{err}</div>}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          <span className="pill blue">{BOX[c.box] || BOX.other}</span>
          {c.status === 'closed' && <span className="pill gray">في خانة المقفلة</span>}
          <span className={`pill ${AREA[c.area]?.[0]}`}>{AREA[c.area]?.[1]}</span>
          {c.our_role && <span className="pill gray">{ROLE[c.our_role]}</span>}
          {c.risk && <span className={`pill ${RISK[c.risk][0]}`}>{RISK[c.risk][1]}</span>}
          {c.needs_review && <span className="pill amber">فتحها الذكاء: تأكد من التفاصيل</span>}
          <span className="grow" />
          {!ro && <button type="button" className="chip" onClick={() => setEdit(true)}><Icon name="gear" size={16} /> تعديل</button>}
        </div>
        <h1 style={{ fontSize: 22 }}>{c.title}</h1>
        {c.summary && <div>{c.summary}</div>}
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8 }}>
          {[['رقم الدعوى', c.case_number], ['الرقم الآلي', c.auto_number], ['المحكمة', c.court], ['الدائرة', c.circuit], ['القاضي', c.judge],
            ['الخصم', c.opponent], ['محامي الخصم', c.opponent_lawyer], ['مكتبنا', c.law_office], ['محامينا', c.lawyer_record_name || c.lawyer_name],
            ['المبلغ المطلوب', c.claimed_amount != null ? kd(c.claimed_amount) : null], ['تقديرنا (تقدير)', c.likely_amount != null ? kd(c.likely_amount) : null],
            ['الأتعاب', `${kd(c.fees_paid)} من ${kd(c.fees_total)}`], ['الجلسة الجاية', c.next_hearing ? `${fmtDate(c.next_hearing)}${daysTo(c.next_hearing) >= 0 ? ` (بعد ${days(daysTo(c.next_hearing))})` : ''}` : null],
            ['الموظف', c.employee_name]].filter(([, v]) => v).map(([k, v]) => (
            <div key={k}><div className="sub">{k}</div><div style={{ fontWeight: 500 }}>{v}</div></div>
          ))}
        </div>
        {c.needs_review && !ro && <button type="button" className="btn" onClick={() => save({ needs_review: false })}><Icon name="check" /> التفاصيل صحيحة</button>}
      </div>

      <div className="card">
        <div className="sub" style={{ marginBottom: 8 }}>وين وصلت القضية</div>
        <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
          {FLOW.map((s, i) => (
            <button key={s} type="button" disabled={ro} className={'chip' + (s === c.status ? ' on' : '')} style={{ opacity: i <= step || step < 0 ? 1 : 0.55, minHeight: 34 }}
              onClick={() => save({ status: s, closed_at: s === 'closed' ? new Date().toISOString() : null })}>{i < step ? '✓ ' : ''}{STATUS[s]}</button>
          ))}
        </div>
      </div>

      <div className="seg" role="tablist">
        {[['notes', 'ملاحظات الملاك'], ['council', 'مجلس الخبراء'], ['timeline', `المواعيد (${events.length})`], ['files', `الأوراق (${files.length})`], ['talk', `تعليقاتنا (${comments.length})`], ['money', 'الأتعاب والدروس']].map(([k, l]) => (
          <a key={k} href="#" className={tab === k ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab(k) }}>{l}</a>
        ))}
      </div>

      {tab === 'notes' && <OwnerNotes id={id} me={me} notes={notes} owners={owners} reload={load} setErr={setErr} />}
      {tab === 'council' && <Council a={analysis} busy={council} onMeet={meet} hasFiles={files.length > 0} ro={ro} />}
      {tab === 'timeline' && <Timeline id={id} me={me} events={events} rems={rems} files={files} reload={load} setErr={setErr} ro={ro} />}
      {tab === 'files' && (
        <div className="grid" style={{ gap: 12 }}>
          {!ro && <SmartUpload employeeId={me} caseId={id} onDone={load} />}
          {files.length === 0 && ro && <div className="sub">ما في أوراق لين الحين.</div>}
          {files.map((f) => <FileCard key={f.id} f={f} reload={load} setErr={setErr} ro={ro} />)}
        </div>
      )}
      {tab === 'talk' && <Comments id={id} me={me} comments={comments} names={names} files={files} reload={load} setErr={setErr} ro={ro} />}
      {tab === 'money' && <Money id={id} me={me} c={c} pays={pays} save={save} reload={load} setErr={setErr} ro={ro} />}

      {edit && !ro && <EditSheet lawyers={lawyers} c={c} onClose={() => setEdit(false)} onSave={async (p) => { await save(p); setEdit(false) }} />}
    </div>
  )
}

function Findings({ list }) {
  if (!list?.length) return <div className="sub">ما عنده ملاحظة في تخصصه.</div>
  return (
    <div className="grid" style={{ gap: 8 }}>
      {list.map((x, i) => (
        <div key={i} className="card" style={{ padding: 10, borderInlineStart: `4px solid ${x.level === 'high' ? 'var(--red)' : x.level === 'medium' ? '#D97706' : 'var(--ok)'}` }}>
          <div className="row" style={{ gap: 6, alignItems: 'flex-start' }}>
            <span className={`pill ${LEVEL[x.level]?.[0] || 'gray'}`}>{LEVEL[x.level]?.[1] || ''}</span>
            <div className="grow">
              <div style={{ fontWeight: 500 }}>{x.point}</div>
              {x.solution && <div className="sub" style={{ color: 'var(--green-ink)' }}>الحل: {x.solution}</div>}
              {x.source && <div className="sub">المصدر: {x.source}</div>}
              {x.verify && <div className="sub" style={{ color: '#92400E' }}>⚖️ يتأكد مع المحامي أو النص الرسمي</div>}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
const Bullets = ({ title, list, copy }) => !list?.length ? null : (
  <div className="card">
    <div className="row" style={{ marginBottom: 6 }}>
      <div className="grow" style={{ fontWeight: 600 }}>{title}</div>
      {copy && <button type="button" className="chip" style={{ minHeight: 32 }} onClick={() => navigator.clipboard?.writeText(list.map((x, i) => `${i + 1}. ${x}`).join('\n'))}>نسخ</button>}
    </div>
    <ol style={{ margin: 0, paddingInlineStart: 20, display: 'grid', gap: 4 }}>{list.map((x, i) => <li key={i}>{x}</li>)}</ol>
  </div>
)

function Council({ a, busy, onMeet, hasFiles, ro }) {
  const r = a?.result || {}, j = r.joint || {}
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="card" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="grow">
          <div style={{ fontWeight: 600 }}>مجلس الخبراء الثلاثة</div>
          <div className="sub">تجاري ووزارة التجارة والعدل · عمالي وشؤون موظفين · صحة وباقي الأمور. يقرأون كل الأوراق والمحادثات وملف الموظف ويطلعون رأي واحد.</div>
          {a && <div className="sub">آخر اجتماع: {fmtDate(a.created_at)} · قرأ {a.files_used} ورقة</div>}
        </div>
        {!ro && <button type="button" className="btn primary" disabled={!!busy || !hasFiles} onClick={onMeet}><Icon name="users" /> {a ? 'اجتماع جديد' : 'اجمع المجلس'}</button>}
      </div>
      {busy && <div className="notice">{busy}</div>}
      {!hasFiles && !ro && <div className="sub">ارفع أوراق القضية أول، بعدين اجمع المجلس.</div>}
      {a && (
        <>
          <div className="card" style={{ borderInlineStart: `4px solid ${j.risk === 'high' ? 'var(--red)' : j.risk === 'medium' ? '#D97706' : 'var(--ok)'}` }}>
            <div className="row" style={{ marginBottom: 6 }}>{j.risk && <span className={`pill ${RISK[j.risk][0]}`}>{RISK[j.risk][1]}</span>}<b>الخلاصة</b></div>
            <div>{j.summary}</div>
            {j.exposure && (j.exposure.claimed_kd || j.exposure.likely_max_kd) ? (
              <div className="sub" style={{ marginTop: 8 }}>المطلوب {kd(j.exposure.claimed_kd)} · تقدير المجلس بين {kd(j.exposure.likely_min_kd)} و{kd(j.exposure.likely_max_kd)} (تقدير، مو حكم). {j.exposure.basis}</div>
            ) : null}
          </div>
          {j.problems?.length > 0 && <div className="card"><div style={{ fontWeight: 600, marginBottom: 8 }}>المشاكل وحلولها</div><Findings list={[...j.problems].sort((x, y) => 'hml'.indexOf(x.level?.[0]) - 'hml'.indexOf(y.level?.[0]))} /></div>}
          <Bullets title="أسئلة للمحامية" list={j.questions_for_lawyer} copy />
          <Bullets title="ملاحظات على شغل المحامي" list={j.lawyer_check} />
          <Bullets title="الناقص (أوراق أو معلومات)" list={j.missing} />
          <Bullets title="تناقضات" list={j.contradictions} />
          <Bullets title="نقاط ضعف الخصم" list={j.other_side_weak_points} />
          <Bullets title="نقاط ضعفنا" list={j.our_weak_points} />
          <Bullets title="الخطوات الجاية" list={j.next_steps} />
          {j.dates?.length > 0 && <Bullets title="تواريخ في الأوراق" list={j.dates.map((d) => `${d.date} · ${d.what}${d.source ? ` (${d.source})` : ''}`)} />}
          <Bullets title="دروس تتحول قواعد في HR" list={j.lessons_for_hr} />
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
            {[['commercial', 'خبير التجاري والعدل'], ['labour', 'خبير العمل وشؤون الموظفين'], ['health_other', 'خبير الصحة وباقي الأمور']].map(([k, l]) => (
              <div key={k} className="card" style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
                <div style={{ fontWeight: 600 }}>{l}</div>
                {r[k]?.verdict && <div className="sub">{r[k].verdict}</div>}
                <Findings list={r[k]?.findings} />
              </div>
            ))}
          </div>
          {r.suspicious_text && <div className="warn"><Icon name="warn" /> بعض الأوراق فيها كلام موجّه للذكاء الاصطناعي، وتجاهله المجلس.</div>}
          <div className="sub">هذا التحليل يساعد المحامي وما يغني عنه. أي موعد أو مدة قانونية تتأكد مع المحامي أو من سجل المحكمة قبل ما تعتمدون عليها.</div>
        </>
      )}
    </div>
  )
}

function Timeline({ id, me, events, rems, files, reload, setErr, ro }) {
  const [ev, setEv] = useState(null)
  const [rm, setRm] = useState(null)
  const fname = (fid) => files.find((f) => f.id === fid)?.file_name
  const upd = async (t, rid, p) => { const { error } = await supabase.from(t).update(p).eq('id', rid); if (error) setErr(errMsg(error)); reload() }
  const add = async (t, row) => { const { error } = await supabase.from(t).insert({ ...row, case_id: id, created_by: me, confirmed: true }); if (error) setErr(errMsg(error)); reload() }
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}><b className="grow">التذكيرات</b>{!ro && <button type="button" className="chip" onClick={() => setRm({ due_date: '', title: '', remind_days_before: 2 })}><Icon name="plus" size={16} /> تذكير</button>}</div>
        {rm && (
          <div className="grid" style={{ gap: 8, marginBottom: 10 }}>
            <input className="input" placeholder="مثلاً: جلسة الاستئناف / تسليم مذكرة / دفع الأتعاب" value={rm.title} onChange={(e) => setRm({ ...rm, title: e.target.value })} />
            <div className="row"><input className="input" type="date" value={rm.due_date} onChange={(e) => setRm({ ...rm, due_date: e.target.value })} />
              <select className="input" value={rm.remind_days_before} onChange={(e) => setRm({ ...rm, remind_days_before: +e.target.value })}>{[0, 1, 2, 3, 7, 14].map((d) => <option key={d} value={d}>{d === 0 ? 'نفس اليوم' : `قبل ${days(d)}`}</option>)}</select></div>
            <div className="row"><button type="button" className="btn primary" disabled={!rm.title || !rm.due_date} onClick={async () => { await add('legal_reminders', rm); setRm(null) }}>حفظ</button><button type="button" className="btn" onClick={() => setRm(null)}>إلغاء</button></div>
          </div>
        )}
        {rems.length === 0 ? <div className="sub">ما في تذكيرات.</div> : (
          <div className="list">{rems.map((r) => (
            <div key={r.id} className="list-item" style={{ opacity: r.done ? 0.5 : 1 }}>
              <span className="grow">{r.title}<div className="sub">{fmtDate(r.due_date)} · {r.remind_days_before ? `ينبّهكم قبل ${days(r.remind_days_before)}` : 'ينبّهكم نفس اليوم'}{r.from_ai ? ` · من ورقة: ${fname(r.source_file_id) || ''}` : ''}</div></span>
              {!ro && !r.confirmed && !r.done && <button type="button" className="chip" onClick={() => upd('legal_reminders', r.id, { confirmed: true })}>أكّدته مع المحامي</button>}
              {!ro && <button type="button" className="chip" onClick={() => upd('legal_reminders', r.id, { done: !r.done })}>{r.done ? 'رجّعه' : 'خلص'}</button>}
            </div>))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}><b className="grow">مسار القضية</b>{!ro && <button type="button" className="chip" onClick={() => setEv({ event_date: '', kind: 'update', title: '' })}><Icon name="plus" size={16} /> حدث</button>}</div>
        {ev && (
          <div className="grid" style={{ gap: 8, marginBottom: 10 }}>
            <div className="row"><select className="input" value={ev.kind} onChange={(e) => setEv({ ...ev, kind: e.target.value })}>{Object.entries(EVENT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <input className="input" type="date" value={ev.event_date} onChange={(e) => setEv({ ...ev, event_date: e.target.value })} /></div>
            <input className="input" placeholder="وش صار؟" value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} />
            <div className="row"><button type="button" className="btn primary" disabled={!ev.title} onClick={async () => { await add('legal_events', { ...ev, event_date: ev.event_date || null }); setEv(null) }}>حفظ</button><button type="button" className="btn" onClick={() => setEv(null)}>إلغاء</button></div>
          </div>
        )}
        {events.length === 0 ? <div className="sub">ما في أحداث لين الحين. {ro ? '' : 'ارفع الأوراق والنظام يطلعها.'}</div> : (
          <div className="list">{events.map((e) => (
            <div key={e.id} className="list-item" style={{ alignItems: 'flex-start' }}>
              <span className="pill gray" style={{ minWidth: 70, textAlign: 'center' }}>{EVENT[e.kind]}</span>
              <div className="grow">
                <div style={{ fontWeight: 500 }}>{e.title}</div>
                <div className="sub">{e.event_date ? fmtDate(e.event_date) : 'بدون تاريخ'}{e.from_ai ? ` · قرأه الذكاء من: ${fname(e.source_file_id) || 'ورقة'}` : ''}</div>
                {e.details && <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{e.details}</div>}
              </div>
              {!ro && e.from_ai && !e.confirmed && <button type="button" className="chip" onClick={() => upd('legal_events', e.id, { confirmed: true })}>صحيح</button>}
            </div>))}
          </div>
        )}
      </div>
    </div>
  )
}

function FileCard({ f, reload, setErr, ro }) {
  const a = f.ai_data || {}
  const [busy, setBusy] = useState(false)
  const del = async () => {
    if (!window.confirm(`تحذف «${f.file_name || 'الورقة'}» نهائياً؟ الملف ينمسح من التخزين وما يرجع. المواعيد اللي طلعت منها تبقى.`)) return
    setBusy(true)
    const { error } = await deleteLegalFile(f)
    setBusy(false)
    if (error) return setErr(errMsg(error))
    reload()
  }
  return (
    <div className="card" style={{ padding: 12, display: 'grid', gap: 4 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <span className="pill gray">{KIND[f.kind] || 'ورقة'}</span>
        <span className="grow" style={{ fontWeight: 500 }}>{f.file_name || 'ورقة'}</span>
        {f.doc_date && <span className="sub">{fmtDate(f.doc_date)}</span>}
        {f.path && <button type="button" className="chip" style={{ minHeight: 32 }} onClick={() => openLegalFile(f.path)}>فتح</button>}
        {!ro && <button type="button" className="chip" style={{ minHeight: 32, color: 'var(--red)' }} disabled={busy} onClick={del}>حذف الورقة</button>}
      </div>
      {a.summary_ar && <div className="sub">{a.summary_ar}</div>}
      {f.ai_status === 'failed' && <div className="sub" style={{ color: 'var(--red)' }}>ما انقرت: {f.ai_error}</div>}
      {f.pasted_text && <details><summary className="sub">النص</summary><div className="sub" style={{ whiteSpace: 'pre-wrap', maxHeight: 240, overflow: 'auto' }}>{f.pasted_text}</div></details>}
    </div>
  )
}

// one box per owner: everyone reads every box, each writes only their own (the database enforces it)
function OwnerNotes({ id, me, notes, owners, reload, setErr }) {
  const mine = notes.find((n) => n.owner_id === me)
  const [body, setBody] = useState(mine?.body || '')
  const [saved, setSaved] = useState(false)
  useEffect(() => { setBody(mine?.body || '') }, [mine?.body])
  const save = async () => {
    const { error } = mine
      ? await supabase.from('legal_owner_notes').update({ body }).eq('id', mine.id)
      : await supabase.from('legal_owner_notes').insert({ case_id: id, owner_id: me, body })
    if (error) return setErr(errMsg(error))
    setSaved(true); setTimeout(() => setSaved(false), 2000); reload()
  }
  const list = owners.length ? owners : [{ id: me, full_name: 'أنا' }]
  return (
    <div className="grid" style={{ gap: 10 }}>
      <div className="sub">كل مالك له خانته. الكل يقرأ، وكل واحد يكتب في خانته بس.</div>
      {list.map((o) => {
        const n = notes.find((x) => x.owner_id === o.id)
        const isMe = o.id === me
        return (
          <div key={o.id} className="card grid" style={{ gap: 6, background: isMe ? 'var(--green-soft)' : undefined }}>
            <div className="row"><b className="grow">{o.full_name}{isMe ? ' (خانتي)' : ''}</b>{n?.updated_at && <span className="sub">آخر تعديل {fmtDate(n.updated_at)}</span>}</div>
            {isMe ? <>
              <textarea className="input" style={ta} rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="اكتب ملاحظاتك على القضية…" />
              <div className="row"><button type="button" className="btn primary" disabled={body === (mine?.body || '')} onClick={save}>حفظ</button>{saved && <span className="sub">انحفظت</span>}</div>
            </> : <div style={{ whiteSpace: 'pre-wrap' }} className={n?.body ? '' : 'sub'}>{n?.body || 'ما كتب شي لين الحين.'}</div>}
          </div>
        )
      })}
    </div>
  )
}

function Comments({ id, me, comments, names, files, reload, setErr, ro }) {
  const [body, setBody] = useState('')
  const [fileId, setFileId] = useState('')
  const send = async () => {
    const { error } = await supabase.from('legal_comments').insert({ case_id: id, body: body.trim(), author: me, file_id: fileId || null })
    if (error) return setErr(errMsg(error))
    setBody(''); setFileId(''); reload()
  }
  return (
    <div className="card grid" style={{ gap: 10 }}>
      {comments.length === 0 && <div className="sub">ما في تعليقات. أي ملاحظة منكم تدخل في اجتماع المجلس الجاي.</div>}
      {comments.map((m) => (
        <div key={m.id} className="card" style={{ padding: 10, background: m.author === me ? 'var(--green-soft)' : undefined }}>
          <div className="row"><b className="grow">{names[m.author] || 'مالك'}</b><span className="sub">{fmtDate(m.created_at)}</span>
            {m.author === me && <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} aria-label="حذف" onClick={async () => { await supabase.from('legal_comments').delete().eq('id', m.id); reload() }}><Icon name="trash" size={14} /></button>}</div>
          {m.file_id && <div className="sub">على: {files.find((f) => f.id === m.file_id)?.file_name || 'ورقة'}</div>}
          <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
        </div>
      ))}
      {!ro && <>
      <textarea className="input" style={ta} rows={3} placeholder="اكتب تعليقك للشريك…" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="row">
        <select className="input" value={fileId} onChange={(e) => setFileId(e.target.value)}><option value="">على القضية كلها</option>{files.map((f) => <option key={f.id} value={f.id}>{f.file_name || KIND[f.kind]}</option>)}</select>
        <button type="button" className="btn primary" disabled={!body.trim()} onClick={send}>إرسال</button>
      </div>
      </>}
    </div>
  )
}

function Money({ id, me, c, pays, save, reload, setErr, ro }) {
  const [p, setP] = useState(null)
  const [lessons, setLessons] = useState(c.lessons || '')
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}><b className="grow">أتعاب المحامي</b>{!ro && <button type="button" className="chip" onClick={() => setP({ amount: '', paid_on: '', note: '' })}><Icon name="plus" size={16} /> دفعة</button>}</div>
        <div className="sub" style={{ marginBottom: 8 }}>المتفق عليه {kd(c.fees_total)} · المدفوع {kd(c.fees_paid)} · الباقي {kd(Number(c.fees_total || 0) - Number(c.fees_paid || 0))}</div>
        {p && (
          <div className="grid" style={{ gap: 8, marginBottom: 10 }}>
            <div className="row"><input className="input" inputMode="decimal" placeholder="المبلغ د.ك" value={p.amount} onChange={(e) => setP({ ...p, amount: e.target.value })} /><input className="input" type="date" value={p.paid_on} onChange={(e) => setP({ ...p, paid_on: e.target.value })} /></div>
            <input className="input" placeholder="ملاحظة" value={p.note} onChange={(e) => setP({ ...p, note: e.target.value })} />
            <div className="row"><button type="button" className="btn primary" disabled={!(+p.amount > 0)} onClick={async () => {
              const { error } = await supabase.from('legal_payments').insert({ case_id: id, lawyer_id: c.lawyer_id || null, amount: +p.amount, paid_on: p.paid_on || null, note: p.note || null, created_by: me })
              if (error) return setErr(errMsg(error))
              setP(null); reload()
            }}>حفظ</button><button type="button" className="btn" onClick={() => setP(null)}>إلغاء</button></div>
          </div>
        )}
        <div className="list">{pays.map((x) => <div key={x.id} className="list-item"><span className="grow">{kd(x.amount)}<div className="sub">{x.paid_on ? fmtDate(x.paid_on) : ''} {x.note || ''}</div></span>
          {!ro && <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} aria-label="حذف الدفعة" onClick={async () => {
            if (!window.confirm(`تحذف دفعة ${kd(x.amount)}؟`)) return
            const { error } = await supabase.from('legal_payments').delete().eq('id', x.id)
            if (error) return setErr(errMsg(error))
            reload()
          }}><Icon name="trash" size={14} /></button>}</div>)}</div>
      </div>
      <div className="card grid" style={{ gap: 8 }}>
        <b>الدروس: وش نغيّر في HR عشان ما تتكرر؟</b>
        {ro ? <div style={{ whiteSpace: 'pre-wrap' }} className={c.lessons ? '' : 'sub'}>{c.lessons || 'ما انكتبت دروس لين الحين.'}</div> : <>
        <textarea className="input" style={ta} rows={4} value={lessons} onChange={(e) => setLessons(e.target.value)} placeholder="مثلاً: كل موظف يوقّع على استلام لائحة الجزاءات من أول يوم." />
        <button type="button" className="btn" onClick={() => save({ lessons })}>حفظ الدروس</button></>}
      </div>
    </div>
  )
}

function EditSheet({ c, lawyers = [], onClose, onSave }) {
  const [f, setF] = useState(() => {
    const k = ['title', 'box', 'lawyer_id', 'area', 'our_role', 'case_number', 'auto_number', 'court', 'circuit', 'judge', 'opponent', 'opponent_lawyer', 'law_office', 'lawyer_name', 'employee_id', 'next_hearing', 'claimed_amount', 'likely_amount', 'fees_total', 'summary']
    return Object.fromEntries(k.map((x) => [x, c[x] ?? '']))
  })
  const [emps, setEmps] = useState([])
  useEffect(() => { supabase.from('employees').select('id,full_name').order('full_name').then(({ data }) => setEmps(data || [])) }, [])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const txt = [['title', 'عنوان القضية'], ['case_number', 'رقم الدعوى'], ['auto_number', 'الرقم الآلي'], ['court', 'المحكمة'], ['circuit', 'الدائرة'], ['judge', 'القاضي'],
    ['opponent', 'الخصم'], ['opponent_lawyer', 'محامي الخصم'], ['law_office', 'مكتب المحاماة حقنا'], ['lawyer_name', 'المحامي حقنا']]
  const out = () => {
    const p = { ...f, needs_review: false }
    for (const k of ['claimed_amount', 'likely_amount', 'fees_total']) p[k] = p[k] === '' ? null : Number(p[k])
    for (const k of ['our_role', 'employee_id', 'next_hearing', 'lawyer_id']) if (p[k] === '') p[k] = null
    if (!p.box) p.box = 'other'
    onSave(p)
  }
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><b>تفاصيل القضية</b><button type="button" className="icon-btn" onClick={onClose} aria-label="إغلاق"><Icon name="x" /></button></div>
        <div className="form">
          <div className="field"><label>الخانة</label><select className="input" value={f.box} onChange={set('box')}>{Object.entries(BOX).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <div className="field"><label>محامينا (من سجل المحامين)</label><select className="input" value={f.lawyer_id} onChange={set('lawyer_id')}><option value="">—</option>{lawyers.map((l) => <option key={l.id} value={l.id}>{l.name}{l.office ? ` · ${l.office}` : ''}</option>)}</select></div>
          <div className="field"><label>المجال (الخبير الرئيسي)</label><select className="input" value={f.area} onChange={set('area')}>{Object.entries(AREA).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</select></div>
          <div className="field"><label>لوكارب في القضية</label><select className="input" value={f.our_role} onChange={set('our_role')}><option value="">—</option>{Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          {txt.map(([k, l]) => <div key={k} className="field"><label>{l}</label><input className="input" value={f[k]} onChange={set(k)} /></div>)}
          {f.area === 'labour' && <div className="field"><label>الموظف (يربط ملفه في HR بالقضية)</label><select className="input" value={f.employee_id} onChange={set('employee_id')}><option value="">—</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select></div>}
          <div className="field"><label>الجلسة الجاية</label><input className="input" type="date" value={f.next_hearing} onChange={set('next_hearing')} /></div>
          {[['claimed_amount', 'المبلغ المطلوب (د.ك)'], ['likely_amount', 'تقديرنا لو خسرنا (د.ك)'], ['fees_total', 'أتعاب المحامي المتفق عليها (د.ك)']].map(([k, l]) => (
            <div key={k} className="field"><label>{l}</label><input className="input" inputMode="decimal" value={f[k]} onChange={set(k)} /></div>))}
          <div className="field"><label>ملخص</label><textarea className="input" style={ta} rows={3} value={f.summary} onChange={set('summary')} /></div>
          <button type="button" className="btn primary block" disabled={!f.title} onClick={out}>حفظ</button>
        </div>
      </div>
    </div>
  )
}

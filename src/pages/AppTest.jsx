import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, fmtTime } from '../lib/supabase'
import { DUR, ST, DUR_EN, ST_EN, planEn } from '../lib/appTestData.js'
import { useLang } from '../lib/i18n.jsx'

// Pilot test of the new subscription system. The call-centre testers each get a list of subscriptions to run
// through the 12 stations; owners watch everything live. All reads and writes go through app_test_* RPCs.
// Testers see the page in their portal language (Arabic, or English for everyone else); the owners' view stays Arabic.
// `en` = show this tester the English copy. Answers are saved by station/line position, so both copies share the data.

// app.html = the new customer app (customer.html is the old look)
const CUSTOMER_APP = 'https://locarb-admin.pages.dev/app.html'
const ADMIN_APP = 'https://locarb-admin.pages.dev'
const first = (name) => String(name || '').trim().split(/\s+/)[0] || ''
const empty = () => ({ f: {}, c: {}, n: {}, q: {}, m: {} })
const clean = (d) => ({ ...empty(), ...(d && typeof d === 'object' ? d : {}) })
const durName = (key, en) => (en ? DUR_EN[key] : DUR[key]?.n) || ''
const planTitle = (r, en) => en ? `${planEn(r.plan_cat)} · ${planEn(r.plan_name)} · ${durName(r.duration_key, en)}` : `${r.plan_cat} · ${r.plan_name} · ${durName(r.duration_key)}`
const payName = (r, en) => (en ? planEn(r.pay_method) : r.pay_method)
const offDays = (r, en) => en
  ? (r.duration_key === 'nw' ? 'Friday and Saturday' : r.duration_key === 'nf' ? 'Friday' : 'As set by the system')
  : (r.duration_key === 'nw' ? 'الجمعة والسبت' : r.duration_key === 'nf' ? 'الجمعة' : 'حسب النظام')

function count(D) {
  let ok = 0, bad = 0, left = 0, stop = false
  const per = ST.map((s, i) => {
    let so = 0, sb = 0
    s.chk.forEach((c, j) => {
      const v = D.c[i + '-' + j]
      if (v === 'y') { ok++; so++ } else if (v === 'n') { bad++; sb++; if (c[1]) stop = true } else left++
    })
    return sb ? 'bad' : so === s.chk.length ? 'ok' : so ? 'part' : ''
  })
  return { ok, bad, left, stop, per }
}
const verdict = (k, status, en) => k.stop ? [en ? 'Failed: a launch-blocking point' : 'فشلت: فيه نقطة توقف الإطلاق', 'var(--red)'] : k.bad ? [en ? 'Has notes' : 'فيها ملاحظات', 'var(--amber)']
  : k.left === 0 ? [en ? 'Passed' : 'نجحت', 'var(--ok)'] : status === 'todo' || k.ok === 0 ? [en ? 'Not started' : 'ما بدأت', 'var(--muted)'] : [en ? 'In progress' : 'شغّال', 'var(--muted)']

export default function AppTest() {
  const { lang } = useLang()
  const [st, setSt] = useState(undefined)
  const [openId, setOpenId] = useState(null)
  const [who, setWho] = useState(null)
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('app_test_state')
    setSt(error ? null : data)
  }, [])
  useEffect(() => { load() }, [load])
  // owners watch live: refresh every 30s while no run is open
  useEffect(() => {
    if (st?.role !== 'admin' || openId) return
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [st?.role, openId, load])

  // owners always get Arabic; a tester gets English when the portal language is not Arabic
  const en = st?.role !== 'admin' && lang !== 'ar'
  const box = (child, ar) => <div dir={ar ? 'rtl' : undefined} lang={ar ? 'ar' : undefined}>{child}</div>
  if (st === undefined) return <div className="center sub">{lang !== 'ar' ? 'Please wait…' : 'لحظة…'}</div>
  if (!st) return (
    <div className="card form" style={{ maxWidth: 480, margin: '40px auto', textAlign: 'center' }}>
      <h2 style={{ fontSize: 18 }}>{lang !== 'ar' ? 'This page is only for the new system test team' : 'الصفحة هذي لفريق تجربة النظام الجديد بس'}</h2>
      <div className="sub">{lang !== 'ar' ? 'If you should be on the team, talk to Ahmed or Badr.' : 'إذا المفروض تكون معاهم، كلّم أحمد أو بدر.'}</div>
    </div>)

  const run = openId && st.runs.find((r) => r.id === openId)
  if (run) return box(<Run key={run.id} run={run} en={en} readOnly={st.role === 'admin'} tester={st.testers.find((t) => t.employee_id === run.employee_id)}
    onBack={() => { setOpenId(null); load() }} />, !en)
  return st.role === 'admin'
    ? box(<AdminHome st={st} who={who} setWho={setWho} open={setOpenId} reload={load} />, true)
    : box(<TesterHome st={st} en={en} open={setOpenId} reload={load} />, !en)
}

function Welcome({ children, en }) {
  if (en) return (
    <div className="card at-hero">
      {children}
      <p>Thank you all, team 🌿</p>
      <p><strong>Badr is counting on the three of you. He chose you because you are the best.</strong></p>
      <p>We need you to test the new system with us. This system will solve all your problems, God willing, so we need your help.</p>
      <p>We will share the tasks out, and each person's tasks are written under their name. You will all need to sit together at a set time in the evening to test the full cycle: subscription, payment, kitchen, packaging, delivery.</p>
      <p className="sub" style={{ margin: 0 }}>If anything stops you or is not clear: contact Ahmed or Badr.</p>
    </div>)
  return (
    <div className="card at-hero">
      {children}
      <p>شباب يعطيكم العافية 🌿</p>
      <p><strong>بدر معتمد عليكم انتوا الثلاثة. اختاركم لأنكم الأفضل.</strong></p>
      <p>معليش، نبيكم تجربون معانا النظام الجديد. هذا النظام راح يحل لكم انتم كل المشاكل إن شاء الله، فمحتاجين منكم مساعدة.</p>
      <p>راح نوزع عليكم المهام، وكل واحد مهامه مكتوبة تحت اسمه. وكلكم لازم تقعدون مع بعض بوقت معيّن بالليل عشان نجرب الدورة كاملة: اشتراك، دفع، مطبخ، باكجينج، توصيل.</p>
      <p className="sub" style={{ margin: 0 }}>أي شي يوقف معاك أو مو واضح: تواصل مع أحمد أو تواصل مع بدر.</p>
    </div>)
}

function TesterRow({ t, mine, onTap, busy, en }) {
  const state = en
    ? (t.ready_at ? (t.done >= t.total && t.total ? 'Finished all tasks' : `Finished ${t.done} of ${t.total}`) : 'Not in yet')
    : (t.ready_at ? (t.done >= t.total && t.total ? 'خلّص كل مهامه' : `خلّص ${t.done} من ${t.total}`) : 'ما دخل للحين')
  return (
    <button type="button" className={'at-name' + (mine ? ' mine' : '') + (t.ready_at ? ' ready' : '')} onClick={onTap} disabled={busy || (!onTap)}>
      <span className="at-dot">{t.ready_at ? '✓' : ''}</span>
      <span className="grow" style={{ textAlign: 'start' }}>
        <strong>{en ? t.name_en || t.name : t.name}</strong>
        <span className="sub" style={{ display: 'block' }}>{mine && !t.ready_at ? (en ? 'Is this your name? Tap here to start' : 'هذا اسمك؟ اضغط هني عشان تبدأ') : state}</span>
      </span>
      {t.stops > 0 ? <span className="pill" style={{ background: 'var(--red-bg)', color: 'var(--red)' }}>{en ? 'Launch blockers' : 'توقف الإطلاق'}: {t.stops}</span>
        : t.bad > 0 ? <span className="pill" style={{ background: 'var(--amber-bg)', color: 'var(--amber)' }}>{en ? 'Notes' : 'ملاحظات'}: {t.bad}</span> : null}
    </button>)
}

function RunCard({ r, onOpen, en }) {
  const k = count(clean(r.data)); const [v, color] = verdict(k, r.status, en)
  if (en) return (
    <button type="button" className="at-run" onClick={onOpen}>
      <span className="grow" style={{ textAlign: 'start' }}>
        <strong>{planEn(r.plan_cat)} · {planEn(r.plan_name)}</strong>
        <span className="sub" style={{ display: 'block' }}>{durName(r.duration_key, en)} · {r.expected_price == null ? 'Price by grams' : Number(r.expected_price) + ' KD'} · Payment: {payName(r, en)}</span>
      </span>
      <span className="pill" style={{ color, borderColor: 'currentColor' }}>{r.status === 'done' ? 'Done · ' : ''}{v}</span>
    </button>)
  return (
    <button type="button" className="at-run" onClick={onOpen}>
      <span className="grow" style={{ textAlign: 'start' }}>
        <strong>{r.plan_cat} · {r.plan_name}</strong>
        <span className="sub" style={{ display: 'block' }}>{DUR[r.duration_key]?.n} · {r.expected_price == null ? 'السعر حسب الجرامات' : Number(r.expected_price) + ' د.ك'} · الدفع: {r.pay_method}</span>
      </span>
      <span className="pill" style={{ color, borderColor: 'currentColor' }}>{r.status === 'done' ? 'خلصت · ' : ''}{v}</span>
    </button>)
}

function TesterHome({ st, open, reload, en }) {
  const me = st.testers.find((t) => t.employee_id === st.me.employee_id)
  const [busy, setBusy] = useState(false)
  const ready = async () => { setBusy(true); await supabase.rpc('app_test_ready'); await reload(); setBusy(false) }
  const next = st.runs.find((r) => r.status !== 'done')
  return (
    <div className="at">
      <Welcome en={en}>{me?.ready_at ? <h2>{en ? 'Hi' : 'هلا'} {first(en ? st.me.name_en || st.me.name : st.me.name)} 👋</h2> : <h2>{en ? 'New system test' : 'تجربة النظام الجديد'}</h2>}</Welcome>
      <div className="card">
        <h3 className="at-h">{en ? 'Test team' : 'فريق التجربة'}</h3>
        <div className="at-list">
          {st.testers.map((t) => <TesterRow key={t.employee_id} t={t} en={en} mine={t.employee_id === st.me.employee_id} busy={busy}
            onTap={t.employee_id === st.me.employee_id && !t.ready_at ? ready : null} />)}
        </div>
      </div>
      {me?.ready_at && en && (
        <>
          <div className="card">
            <h3 className="at-h">Before you start</h3>
            <ul className="at-ul">
              <li>Customer app: <a href={CUSTOMER_APP} target="_blank" rel="noreferrer">open it here</a>. Admin panel: <a href={ADMIN_APP} target="_blank" rel="noreferrer">here</a>.</li>
              <li>iPhone: use the LoCarb app from TestFlight and update it to the latest version before you start. No TestFlight invitation? Use the link above, it is the same new app.</li>
              <li>In your first comment, write what you tested on: the iPhone app (with its version) or the link.</li>
              <li>The system is in test mode: no real money is charged. The test cards are written for you at the payment station. Do not use your own card.</li>
              <li>Each task = one subscription that you take through 12 stations. At each point tap ✓ if it worked and ✗ if it did not, and write what happened.</li>
              <li>Write your comment honestly at every station. What you write is what we will fix.</li>
              <li>Everything saves by itself, so you can leave and come back to finish.</li>
            </ul>
          </div>
          <div className="card">
            <h3 className="at-h">Your tasks ({st.runs.filter((r) => r.status === 'done').length} of {st.runs.length})</h3>
            {next && <button className="btn primary" style={{ width: '100%', marginBottom: 12 }} onClick={() => open(next.id)}>{next.status === 'doing' ? 'Continue the task you stopped on' : 'Start the next task'}</button>}
            <div className="at-list">{st.runs.map((r) => <RunCard key={r.id} r={r} en onOpen={() => open(r.id)} />)}</div>
          </div>
        </>)}
      {me?.ready_at && !en && (
        <>
          <div className="card">
            <h3 className="at-h">قبل لا تبدأ</h3>
            <ul className="at-ul">
              <li>تطبيق الزبون: <a href={CUSTOMER_APP} target="_blank" rel="noreferrer">افتحه من هني</a>. لوحة الإدارة: <a href={ADMIN_APP} target="_blank" rel="noreferrer">من هني</a>.</li>
              <li>آيفون: استخدم تطبيق لوكارب من TestFlight، وحدّثه لآخر نسخة قبل لا تبدأ. ما عندك دعوة TestFlight؟ استخدم الرابط اللي فوق، نفس التطبيق الجديد.</li>
              <li>اكتب في أول تعليق على شنو جربت: تطبيق الآيفون (ورقم نسخته) أو الرابط.</li>
              <li>النظام على وضع التجربة: ما في فلوس حقيقية تنخصم. بطاقات التجربة مكتوبة لك عند محطة الدفع. ممنوع تستخدم بطاقتك.</li>
              <li>كل مهمة = اشتراك واحد تمشي فيه 12 محطة. عند كل نقطة اضغط ✓ إذا مشت و ✗ إذا ما مشت، واكتب شنو صار.</li>
              <li>اكتب تعليقك بصراحة عند كل محطة. اللي تكتبه هو اللي راح نعدّل عليه.</li>
              <li>كل شي ينحفظ بروحه، تقدر تطلع وترجع تكمل.</li>
            </ul>
          </div>
          <div className="card">
            <h3 className="at-h">مهامك ({st.runs.filter((r) => r.status === 'done').length} من {st.runs.length})</h3>
            {next && <button className="btn primary" style={{ width: '100%', marginBottom: 12 }} onClick={() => open(next.id)}>{next.status === 'doing' ? 'كمّل المهمة اللي واقف عليها' : 'ابدأ المهمة الجاية'}</button>}
            <div className="at-list">{st.runs.map((r) => <RunCard key={r.id} r={r} onOpen={() => open(r.id)} />)}</div>
          </div>
        </>)}
    </div>)
}

function AdminHome({ st, who, setWho, open, reload }) {
  const runs = who ? st.runs.filter((r) => r.employee_id === who) : st.runs
  const done = st.runs.filter((r) => r.status === 'done').length
  const name = (id) => st.testers.find((t) => t.employee_id === id)?.name || ''
  // every failed check and every comment, newest tester activity first
  const issues = useMemo(() => {
    const out = []
    runs.forEach((r) => {
      const D = clean(r.data)
      ST.forEach((s, i) => {
        s.chk.forEach((c, j) => { if (D.c[i + '-' + j] === 'n') out.push({ r, s: i + 1, st: s.t, kind: c[1] ? 'stop' : 'bad', text: c[0], note: D.n[i + '-' + j] }) })
        if (D.m[i]) out.push({ r, s: i + 1, st: s.t, kind: 'note', text: D.m[i] })
        ;(D.q[i] || []).forEach((x) => { if (x.a) out.push({ r, s: i + 1, st: s.t, kind: 'qa', text: x.q, note: x.a }) })
      })
    })
    const w = { stop: 0, bad: 1, note: 2, qa: 3 }
    return out.sort((a, b) => w[a.kind] - w[b.kind])
  }, [runs])
  return (
    <div className="at">
      <div className="card at-hero">
        <h2>متابعة تجربة النظام الجديد</h2>
        <p className="sub" style={{ margin: 0 }}>خلصوا {done} من {st.runs.length} مهمة · الصفحة تتحدث بروحها كل نص دقيقة <button className="btn" style={{ marginInlineStart: 8 }} onClick={reload}>تحديث</button></p>
      </div>
      <div className="card">
        <h3 className="at-h">الفريق (اضغط على الاسم عشان تشوف شغله بس)</h3>
        <div className="at-list">
          {st.testers.map((t) => (
            <div key={t.employee_id} style={{ outline: who === t.employee_id ? '2px solid var(--green)' : 'none', borderRadius: 14 }}>
              <TesterRow t={t} onTap={() => setWho(who === t.employee_id ? null : t.employee_id)} />
              {t.last_at ? <div className="sub" style={{ padding: '2px 14px 6px' }}>آخر حركة: {fmtTime(t.last_at)}</div> : null}
            </div>))}
        </div>
      </div>
      <div className="card">
        <h3 className="at-h">المشاكل والتعليقات {who ? `· ${name(who)}` : '· الكل'} ({issues.length})</h3>
        {!issues.length && <div className="sub">ما في شي مكتوب للحين.</div>}
        <div className="at-list">
          {issues.map((x, i) => (
            <button type="button" key={i} className="at-issue" onClick={() => open(x.r.id)}>
              <span className="pill" style={x.kind === 'stop' ? { background: 'var(--red-bg)', color: 'var(--red)' } : x.kind === 'bad' ? { background: 'var(--amber-bg)', color: 'var(--amber)' } : {}}>
                {x.kind === 'stop' ? 'يوقف الإطلاق' : x.kind === 'bad' ? 'فشل' : x.kind === 'note' ? 'تعليق' : 'سؤال وجواب'}</span>
              <strong>{x.text}</strong>
              {x.note ? <span>{x.note}</span> : null}
              <span className="sub">{name(x.r.employee_id)} · محطة {x.s}: {x.st} · {planTitle(x.r)}</span>
            </button>))}
        </div>
      </div>
      <div className="card">
        <h3 className="at-h">المهام {who ? `· ${name(who)}` : ''}</h3>
        <div className="at-list">{runs.map((r) => (
          <div key={r.id}>{!who && <div className="sub" style={{ padding: '0 4px 2px' }}>{name(r.employee_id)}</div>}<RunCard r={r} onOpen={() => open(r.id)} /></div>))}</div>
      </div>
    </div>)
}

function Run({ run, readOnly, tester, onBack, en }) {
  const STX = en ? ST_EN : ST
  const [D, setD] = useState(() => clean(run.data))
  const [phone, setPhone] = useState(run.customer_phone || '')
  const [done, setDone] = useState(run.status === 'done')
  const [saved, setSaved] = useState('')
  const [asking, setAsking] = useState(null)
  const [askMsg, setAskMsg] = useState({})
  const latest = useRef({ D, phone, done }); latest.current = { D, phone, done }
  const dirty = useRef(false); const timer = useRef(null)
  const k = count(D); const [v, color] = verdict(k, 'doing', en)

  const flush = useCallback(async () => {
    if (readOnly || !dirty.current) return
    dirty.current = false
    const { D: d, phone: p, done: dn } = latest.current; const c = count(d)
    const { error } = await supabase.rpc('app_test_save', { p_run: run.id, p_data: d, p_phone: p, p_ok: c.ok, p_bad: c.bad, p_left: c.left, p_stop: c.stop, p_done: dn })
    if (error) { dirty.current = true; setSaved(en ? 'Not saved. Check your internet.' : 'ما انحفظ. تأكد من النت.') } else setSaved(en ? 'Saved ✓' : 'انحفظ ✓')
  }, [readOnly, run.id, en])
  const touch = useCallback(() => {
    if (readOnly) return
    dirty.current = true; setSaved(en ? 'Saving…' : 'يحفظ…')
    clearTimeout(timer.current); timer.current = setTimeout(flush, 1200)
  }, [flush, readOnly, en])
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', f)
    return () => { document.removeEventListener('visibilitychange', f); clearTimeout(timer.current); flush() }
  }, [flush])

  const set = (part, key, val) => { if (readOnly) return; setD((x) => ({ ...x, [part]: { ...x[part], [key]: val } })); touch() }
  const finish = (val) => { setDone(val); latest.current.done = val; dirty.current = true; clearTimeout(timer.current); flush() }

  const ask = async (i) => {
    setAsking(i); setAskMsg((m) => ({ ...m, [i]: '' }))
    const s = STX[i]
    const body = {
      lang: en ? 'en' : 'ar', plan: planTitle(run, en), pay: payName(run, en), station: s.t, lane: s.lane, todo: s.todo,
      recs: s.rec.map((x, j) => ({ label: x, value: D.f['r-' + i + '-' + j] || '' })),
      checks: s.chk.map((c, j) => ({ text: c[0], state: D.c[i + '-' + j] || '', note: D.n[i + '-' + j] || '' })),
      comment: D.m[i] || '', asked: (D.q[i] || []).map((x) => x.q),
    }
    const { data, error } = await supabase.functions.invoke('apptest-ask', { body })
    const arr = !error && Array.isArray(data?.questions) ? data.questions : []
    if (arr.length) { setD((x) => ({ ...x, q: { ...x.q, [i]: [...(x.q[i] || []), ...arr.map((q) => ({ q, a: '' }))] } })); touch() }
    else setAskMsg((m) => ({ ...m, [i]: error || data?.error ? (en ? 'Questions are not available right now, carry on as normal.' : 'الأسئلة مو متاحة الحين، كمّل عادي.') : (en ? 'No questions right now. Carry on checking and try again.' : 'ما في أسئلة الحين. كمّل الفحص وجرب مرة ثانية.') }))
    setAsking(null)
  }
  const setAnswer = (i, n, val) => { if (readOnly) return; setD((x) => ({ ...x, q: { ...x.q, [i]: x.q[i].map((y, m) => (m === n ? { ...y, a: val } : y)) } })); touch() }

  return (
    <div className="at">
      <div className="at-bar no-print">
        <button className="btn" onClick={onBack}>{en ? '← Back' : '→ رجوع'}</button>
        <span className="grow" style={{ color, fontWeight: 600 }}>{v}</span>
        <span className="sub">✓ {k.ok} · ✗ {k.bad} · {en ? 'left' : 'باقي'} {k.left}</span>
      </div>
      <div className="at-rail no-print">
        {STX.map((s, i) => <button key={i} type="button" className={k.per[i]} aria-label={`${en ? 'Station' : 'المحطة'} ${i + 1}: ${s.t}`}
          onClick={() => document.getElementById('at-st-' + i)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{i + 1}</button>)}
      </div>

      <div className="card">
        {readOnly && <div className="sub">تجربة: {tester?.name} (للمشاهدة بس)</div>}
        <h2 style={{ fontSize: 18, margin: '4px 0 10px' }}>{planTitle(run, en)}</h2>
        <div className="at-exp">
          <div><span className="sub">{en ? 'Expected price' : 'السعر المتوقع'}</span><strong>{run.expected_price == null ? (en ? 'By the grams table' : 'حسب جدول الجرامات') : Number(run.expected_price) + (en ? ' KD' : ' د.ك')}</strong></div>
          <div><span className="sub">{en ? 'Payment method for you' : 'طريقة الدفع المطلوبة منك'}</span><strong>{payName(run, en)}</strong></div>
          <div><span className="sub">{en ? 'Number of boxes' : 'عدد البوكسات'}</span><strong>{DUR[run.duration_key]?.box}</strong></div>
          <div><span className="sub">{en ? 'Meals / snacks a day' : 'وجبات / سناكات باليوم'}</span><strong>{run.meals ? run.meals + ' / ' + run.snacks : (en ? "By the customer's choice" : 'حسب اختيار الزبون')}</strong></div>
          <div><span className="sub">{en ? 'Days off' : 'أيام الإجازة'}</span><strong>{offDays(run, en)}</strong></div>
          <div><span className="sub">{en ? 'Longest freeze' : 'أقصى تجميد'}</span><strong>{DUR[run.duration_key]?.pause} {en ? 'days' : 'يوم'}</strong></div>
          <div><span className="sub">{en ? 'Cancellation fee' : 'رسوم الإلغاء'}</span><strong>{en ? '5 KD' : '5 د.ك'}</strong></div>
        </div>
        <label className="field" style={{ marginTop: 12 }}>{en ? 'Mobile number of the test customer you signed up with' : 'رقم موبايل الزبون التجريبي اللي سجلت فيه'}
          <input className="input ltr" inputMode="tel" value={phone} readOnly={readOnly} onChange={(e) => { setPhone(e.target.value); latest.current.phone = e.target.value; touch() }} placeholder={en ? 'e.g. 5xxxxxxx' : 'مثال: 5xxxxxxx'} />
        </label>
      </div>

      {STX.map((s, i) => (
        <section key={i} id={'at-st-' + i} className={'card at-st ' + k.per[i]}>
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <span className="at-num">{i + 1}</span>
            <h3 className="grow" style={{ margin: 0, fontSize: 17 }}>{s.t}</h3>
            <span className="pill">{s.lane}</span>
          </div>
          {i === 2 && <div className="at-info"><strong>{en ? 'Payment method for you in this task' : 'طريقة الدفع المطلوبة منك في هذي المهمة'}: {payName(run, en)}</strong></div>}
          {s.info && <div className="at-info"><div className="at-tag">{en ? 'You need to know' : 'معلومة لازم تعرفها'}</div><ul className="at-ul">{s.info.map((x, j) => <li key={j}>{x}</li>)}</ul></div>}
          <div><div className="at-tag">{en ? 'Do' : 'اعمل'}</div><ol className="at-ul">{s.todo.map((x, j) => <li key={j}>{x}</li>)}</ol></div>
          <div><div className="at-tag">{en ? 'Write down' : 'اكتب'}</div>
            {s.rec.map((x, j) => (
              <label key={j} className="field">{x}
                <input className="input" autoComplete="off" readOnly={readOnly} value={D.f['r-' + i + '-' + j] || ''} onChange={(e) => set('f', 'r-' + i + '-' + j, e.target.value)} />
              </label>))}
          </div>
          <div><div className="at-tag">{en ? 'Check' : 'افحص'}</div>
            {s.chk.map((c, j) => {
              const id = i + '-' + j, val = D.c[id]
              return (
                <div key={j} className={'at-chk ' + (val === 'y' ? 'ok' : val === 'n' ? 'bad' : '')}>
                  <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                    <p className="grow" style={{ margin: 0 }}>{c[0]} {c[1] ? <span className="at-stop">{en ? 'Blocks launch' : 'يوقف الإطلاق'}</span> : null}</p>
                    <button type="button" className="y" aria-pressed={val === 'y'} aria-label={(en ? 'Passed: ' : 'ناجح: ') + c[0]} disabled={readOnly} onClick={() => set('c', id, val === 'y' ? null : 'y')}>✓</button>
                    <button type="button" className="n" aria-pressed={val === 'n'} aria-label={(en ? 'Failed: ' : 'فاشل: ') + c[0]} disabled={readOnly} onClick={() => set('c', id, val === 'n' ? null : 'n')}>✗</button>
                  </div>
                  {val === 'n' && <textarea className="input" rows={2} readOnly={readOnly} placeholder={en ? 'What exactly happened?' : 'شنو اللي صار بالضبط؟'} aria-label={(en ? 'Note on: ' : 'ملاحظة على: ') + c[0]} value={D.n[id] || ''} onChange={(e) => set('n', id, e.target.value)} />}
                </div>)
            })}
          </div>
          {((D.q[i] || []).length > 0 || !readOnly) && (
            <div><div className="at-tag">{en ? "Smart reviewer's questions" : 'أسئلة المراجِع الذكي'}</div>
              {(D.q[i] || []).map((x, n) => (
                <label key={n} className="field">{x.q}
                  <textarea className="input" rows={2} readOnly={readOnly} value={x.a || ''} onChange={(e) => setAnswer(i, n, e.target.value)} />
                </label>))}
              {!readOnly && <button type="button" className="btn" disabled={asking != null} onClick={() => ask(i)}>{asking === i ? (en ? 'Thinking…' : 'يفكر…') : (D.q[i] || []).length ? (en ? 'Ask me other questions' : 'اسألني أسئلة ثانية') : (en ? 'Let the smart reviewer ask me about this station' : 'خل المراجِع الذكي يسألني عن هذي المحطة')}</button>}
              {askMsg[i] ? <div className="sub" style={{ marginTop: 6 }}>{askMsg[i]}</div> : null}
            </div>)}
          <label className="field"><span className="at-tag">{en ? 'Write your comment' : 'اكتب تعليقك'}</span>{en ? 'What did you see at this station? What needs to change?' : 'شنو شفت في هذي المحطة؟ شنو لازم يتغير؟'}
            <textarea className="input" rows={3} readOnly={readOnly} value={D.m[i] || ''} onChange={(e) => set('m', i, e.target.value)} />
          </label>
        </section>))}

      {!readOnly && (
        <div className="card" style={{ textAlign: 'center' }}>
          {done
            ? <><p><strong>{en ? 'This task is marked as done ✓' : 'هذي المهمة مسجلة إنها خلصت ✓'}</strong></p><button className="btn" onClick={() => finish(false)}>{en ? 'I want to change it' : 'أبي أعدّل عليها'}</button> <button className="btn primary" onClick={onBack}>{en ? 'Back to my tasks' : 'ارجع لمهامي'}</button></>
            : <><p className="sub">{k.left
              ? (en ? `${k.left} point(s) not checked yet. You can still finish the task if some points do not apply to you, but write the reason in the comment.` : `باقي ${k.left} نقطة ما فحصتها. تقدر تخلص المهمة حتى لو في نقاط ما تنطبق عليك، بس اكتب السبب في التعليق.`)
              : (en ? 'You checked every point.' : 'فحصت كل النقاط.')}</p>
              <button className="btn primary" onClick={() => finish(true)}>{en ? 'I finished this task' : 'خلصت هذي المهمة'}</button></>}
          <div className="sub" style={{ marginTop: 8 }}>{saved}</div>
        </div>)}
    </div>)
}

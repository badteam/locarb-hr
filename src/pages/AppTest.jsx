import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, fmtTime } from '../lib/supabase'
import { DUR, ST } from '../lib/appTestData.js'

// Pilot test of the new subscription system. The call-centre testers each get a list of subscriptions to run
// through the 12 stations; owners watch everything live. All reads and writes go through app_test_* RPCs.

const CUSTOMER_APP = 'https://locarb-admin.pages.dev/customer.html'
const ADMIN_APP = 'https://locarb-admin.pages.dev'
const first = (name) => String(name || '').trim().split(/\s+/)[0] || ''
const empty = () => ({ f: {}, c: {}, n: {}, q: {}, m: {} })
const clean = (d) => ({ ...empty(), ...(d && typeof d === 'object' ? d : {}) })
const planTitle = (r) => `${r.plan_cat} · ${r.plan_name} · ${DUR[r.duration_key]?.n || ''}`
const offDays = (r) => (r.duration_key === 'nw' ? 'الجمعة والسبت' : r.duration_key === 'nf' ? 'الجمعة' : 'حسب النظام')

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
const verdict = (k, status) => k.stop ? ['فشلت: فيه نقطة توقف الإطلاق', 'var(--red)'] : k.bad ? ['فيها ملاحظات', 'var(--amber)']
  : k.left === 0 ? ['نجحت', 'var(--ok)'] : status === 'todo' || k.ok === 0 ? ['ما بدأت', 'var(--muted)'] : ['شغّال', 'var(--muted)']

export default function AppTest() {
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

  if (st === undefined) return <div className="center sub">لحظة…</div>
  if (!st) return (
    <div className="card form" style={{ maxWidth: 480, margin: '40px auto', textAlign: 'center' }}>
      <h2 style={{ fontSize: 18 }}>الصفحة هذي لفريق تجربة النظام الجديد بس</h2>
      <div className="sub">إذا المفروض تكون معاهم، كلّم أحمد أو بدر.</div>
    </div>)

  const run = openId && st.runs.find((r) => r.id === openId)
  if (run) return <Run key={run.id} run={run} readOnly={st.role === 'admin'} tester={st.testers.find((t) => t.employee_id === run.employee_id)}
    onBack={() => { setOpenId(null); load() }} />
  return st.role === 'admin'
    ? <AdminHome st={st} who={who} setWho={setWho} open={setOpenId} reload={load} />
    : <TesterHome st={st} open={setOpenId} reload={load} />
}

function Welcome({ children }) {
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

function TesterRow({ t, mine, onTap, busy }) {
  const state = t.ready_at ? (t.done >= t.total && t.total ? 'خلّص كل مهامه' : `خلّص ${t.done} من ${t.total}`) : 'ما دخل للحين'
  return (
    <button type="button" className={'at-name' + (mine ? ' mine' : '') + (t.ready_at ? ' ready' : '')} onClick={onTap} disabled={busy || (!onTap)}>
      <span className="at-dot">{t.ready_at ? '✓' : ''}</span>
      <span className="grow" style={{ textAlign: 'start' }}>
        <strong>{t.name}</strong>
        <span className="sub" style={{ display: 'block' }}>{mine && !t.ready_at ? 'هذا اسمك؟ اضغط هني عشان تبدأ' : state}</span>
      </span>
      {t.stops > 0 ? <span className="pill" style={{ background: 'var(--red-bg)', color: 'var(--red)' }}>توقف الإطلاق: {t.stops}</span>
        : t.bad > 0 ? <span className="pill" style={{ background: 'var(--amber-bg)', color: 'var(--amber)' }}>ملاحظات: {t.bad}</span> : null}
    </button>)
}

function RunCard({ r, onOpen }) {
  const k = count(clean(r.data)); const [v, color] = verdict(k, r.status)
  return (
    <button type="button" className="at-run" onClick={onOpen}>
      <span className="grow" style={{ textAlign: 'start' }}>
        <strong>{r.plan_cat} · {r.plan_name}</strong>
        <span className="sub" style={{ display: 'block' }}>{DUR[r.duration_key]?.n} · {r.expected_price == null ? 'السعر حسب الجرامات' : Number(r.expected_price) + ' د.ك'} · الدفع: {r.pay_method}</span>
      </span>
      <span className="pill" style={{ color, borderColor: 'currentColor' }}>{r.status === 'done' ? 'خلصت · ' : ''}{v}</span>
    </button>)
}

function TesterHome({ st, open, reload }) {
  const me = st.testers.find((t) => t.employee_id === st.me.employee_id)
  const [busy, setBusy] = useState(false)
  const ready = async () => { setBusy(true); await supabase.rpc('app_test_ready'); await reload(); setBusy(false) }
  const next = st.runs.find((r) => r.status !== 'done')
  return (
    <div className="at">
      <Welcome>{me?.ready_at ? <h2>هلا {first(st.me.name)} 👋</h2> : <h2>تجربة النظام الجديد</h2>}</Welcome>
      <div className="card">
        <h3 className="at-h">فريق التجربة</h3>
        <div className="at-list">
          {st.testers.map((t) => <TesterRow key={t.employee_id} t={t} mine={t.employee_id === st.me.employee_id} busy={busy}
            onTap={t.employee_id === st.me.employee_id && !t.ready_at ? ready : null} />)}
        </div>
      </div>
      {me?.ready_at && (
        <>
          <div className="card">
            <h3 className="at-h">قبل لا تبدأ</h3>
            <ul className="at-ul">
              <li>تطبيق الزبون: <a href={CUSTOMER_APP} target="_blank" rel="noreferrer">افتحه من هني</a>. لوحة الإدارة: <a href={ADMIN_APP} target="_blank" rel="noreferrer">من هني</a>.</li>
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

function Run({ run, readOnly, tester, onBack }) {
  const [D, setD] = useState(() => clean(run.data))
  const [phone, setPhone] = useState(run.customer_phone || '')
  const [done, setDone] = useState(run.status === 'done')
  const [saved, setSaved] = useState('')
  const [asking, setAsking] = useState(null)
  const [askMsg, setAskMsg] = useState({})
  const latest = useRef({ D, phone, done }); latest.current = { D, phone, done }
  const dirty = useRef(false); const timer = useRef(null)
  const k = count(D); const [v, color] = verdict(k, 'doing')

  const flush = useCallback(async () => {
    if (readOnly || !dirty.current) return
    dirty.current = false
    const { D: d, phone: p, done: dn } = latest.current; const c = count(d)
    const { error } = await supabase.rpc('app_test_save', { p_run: run.id, p_data: d, p_phone: p, p_ok: c.ok, p_bad: c.bad, p_left: c.left, p_stop: c.stop, p_done: dn })
    if (error) { dirty.current = true; setSaved('ما انحفظ. تأكد من النت.') } else setSaved('انحفظ ✓')
  }, [readOnly, run.id])
  const touch = useCallback(() => {
    if (readOnly) return
    dirty.current = true; setSaved('يحفظ…')
    clearTimeout(timer.current); timer.current = setTimeout(flush, 1200)
  }, [flush, readOnly])
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', f)
    return () => { document.removeEventListener('visibilitychange', f); clearTimeout(timer.current); flush() }
  }, [flush])

  const set = (part, key, val) => { if (readOnly) return; setD((x) => ({ ...x, [part]: { ...x[part], [key]: val } })); touch() }
  const finish = (val) => { setDone(val); latest.current.done = val; dirty.current = true; clearTimeout(timer.current); flush() }

  const ask = async (i) => {
    setAsking(i); setAskMsg((m) => ({ ...m, [i]: '' }))
    const s = ST[i]
    const body = {
      plan: planTitle(run), pay: run.pay_method, station: s.t, lane: s.lane, todo: s.todo,
      recs: s.rec.map((x, j) => ({ label: x, value: D.f['r-' + i + '-' + j] || '' })),
      checks: s.chk.map((c, j) => ({ text: c[0], state: D.c[i + '-' + j] || '', note: D.n[i + '-' + j] || '' })),
      comment: D.m[i] || '', asked: (D.q[i] || []).map((x) => x.q),
    }
    const { data, error } = await supabase.functions.invoke('apptest-ask', { body })
    const arr = !error && Array.isArray(data?.questions) ? data.questions : []
    if (arr.length) { setD((x) => ({ ...x, q: { ...x.q, [i]: [...(x.q[i] || []), ...arr.map((q) => ({ q, a: '' }))] } })); touch() }
    else setAskMsg((m) => ({ ...m, [i]: error || data?.error ? 'الأسئلة مو متاحة الحين، كمّل عادي.' : 'ما في أسئلة الحين. كمّل الفحص وجرب مرة ثانية.' }))
    setAsking(null)
  }
  const setAnswer = (i, n, val) => { if (readOnly) return; setD((x) => ({ ...x, q: { ...x.q, [i]: x.q[i].map((y, m) => (m === n ? { ...y, a: val } : y)) } })); touch() }

  return (
    <div className="at">
      <div className="at-bar no-print">
        <button className="btn" onClick={onBack}>→ رجوع</button>
        <span className="grow" style={{ color, fontWeight: 600 }}>{v}</span>
        <span className="sub">✓ {k.ok} · ✗ {k.bad} · باقي {k.left}</span>
      </div>
      <div className="at-rail no-print">
        {ST.map((s, i) => <button key={i} type="button" className={k.per[i]} aria-label={`المحطة ${i + 1}: ${s.t}`}
          onClick={() => document.getElementById('at-st-' + i)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{i + 1}</button>)}
      </div>

      <div className="card">
        {readOnly && <div className="sub">تجربة: {tester?.name} (للمشاهدة بس)</div>}
        <h2 style={{ fontSize: 18, margin: '4px 0 10px' }}>{planTitle(run)}</h2>
        <div className="at-exp">
          <div><span className="sub">السعر المتوقع</span><strong>{run.expected_price == null ? 'حسب جدول الجرامات' : Number(run.expected_price) + ' د.ك'}</strong></div>
          <div><span className="sub">طريقة الدفع المطلوبة منك</span><strong>{run.pay_method}</strong></div>
          <div><span className="sub">عدد البوكسات</span><strong>{DUR[run.duration_key]?.box}</strong></div>
          <div><span className="sub">وجبات / سناكات باليوم</span><strong>{run.meals ? run.meals + ' / ' + run.snacks : 'حسب اختيار الزبون'}</strong></div>
          <div><span className="sub">أيام الإجازة</span><strong>{offDays(run)}</strong></div>
          <div><span className="sub">أقصى تجميد</span><strong>{DUR[run.duration_key]?.pause} يوم</strong></div>
          <div><span className="sub">رسوم الإلغاء</span><strong>5 د.ك</strong></div>
        </div>
        <label className="field" style={{ marginTop: 12 }}>رقم موبايل الزبون التجريبي اللي سجلت فيه
          <input className="input ltr" inputMode="tel" value={phone} readOnly={readOnly} onChange={(e) => { setPhone(e.target.value); latest.current.phone = e.target.value; touch() }} placeholder="مثال: 5xxxxxxx" />
        </label>
      </div>

      {ST.map((s, i) => (
        <section key={i} id={'at-st-' + i} className={'card at-st ' + k.per[i]}>
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <span className="at-num">{i + 1}</span>
            <h3 className="grow" style={{ margin: 0, fontSize: 17 }}>{s.t}</h3>
            <span className="pill">{s.lane}</span>
          </div>
          {i === 2 && <div className="at-info"><strong>طريقة الدفع المطلوبة منك في هذي المهمة: {run.pay_method}</strong></div>}
          {s.info && <div className="at-info"><div className="at-tag">معلومة لازم تعرفها</div><ul className="at-ul">{s.info.map((x, j) => <li key={j}>{x}</li>)}</ul></div>}
          <div><div className="at-tag">اعمل</div><ol className="at-ul">{s.todo.map((x, j) => <li key={j}>{x}</li>)}</ol></div>
          <div><div className="at-tag">اكتب</div>
            {s.rec.map((x, j) => (
              <label key={j} className="field">{x}
                <input className="input" autoComplete="off" readOnly={readOnly} value={D.f['r-' + i + '-' + j] || ''} onChange={(e) => set('f', 'r-' + i + '-' + j, e.target.value)} />
              </label>))}
          </div>
          <div><div className="at-tag">افحص</div>
            {s.chk.map((c, j) => {
              const id = i + '-' + j, val = D.c[id]
              return (
                <div key={j} className={'at-chk ' + (val === 'y' ? 'ok' : val === 'n' ? 'bad' : '')}>
                  <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                    <p className="grow" style={{ margin: 0 }}>{c[0]} {c[1] ? <span className="at-stop">يوقف الإطلاق</span> : null}</p>
                    <button type="button" className="y" aria-pressed={val === 'y'} aria-label={'ناجح: ' + c[0]} disabled={readOnly} onClick={() => set('c', id, val === 'y' ? null : 'y')}>✓</button>
                    <button type="button" className="n" aria-pressed={val === 'n'} aria-label={'فاشل: ' + c[0]} disabled={readOnly} onClick={() => set('c', id, val === 'n' ? null : 'n')}>✗</button>
                  </div>
                  {val === 'n' && <textarea className="input" rows={2} readOnly={readOnly} placeholder="شنو اللي صار بالضبط؟" aria-label={'ملاحظة على: ' + c[0]} value={D.n[id] || ''} onChange={(e) => set('n', id, e.target.value)} />}
                </div>)
            })}
          </div>
          {((D.q[i] || []).length > 0 || !readOnly) && (
            <div><div className="at-tag">أسئلة المراجِع الذكي</div>
              {(D.q[i] || []).map((x, n) => (
                <label key={n} className="field">{x.q}
                  <textarea className="input" rows={2} readOnly={readOnly} value={x.a || ''} onChange={(e) => setAnswer(i, n, e.target.value)} />
                </label>))}
              {!readOnly && <button type="button" className="btn" disabled={asking != null} onClick={() => ask(i)}>{asking === i ? 'يفكر…' : (D.q[i] || []).length ? 'اسألني أسئلة ثانية' : 'خل المراجِع الذكي يسألني عن هذي المحطة'}</button>}
              {askMsg[i] ? <div className="sub" style={{ marginTop: 6 }}>{askMsg[i]}</div> : null}
            </div>)}
          <label className="field"><span className="at-tag">اكتب تعليقك</span>شنو شفت في هذي المحطة؟ شنو لازم يتغير؟
            <textarea className="input" rows={3} readOnly={readOnly} value={D.m[i] || ''} onChange={(e) => set('m', i, e.target.value)} />
          </label>
        </section>))}

      {!readOnly && (
        <div className="card" style={{ textAlign: 'center' }}>
          {done
            ? <><p><strong>هذي المهمة مسجلة إنها خلصت ✓</strong></p><button className="btn" onClick={() => finish(false)}>أبي أعدّل عليها</button> <button className="btn primary" onClick={onBack}>ارجع لمهامي</button></>
            : <><p className="sub">{k.left ? `باقي ${k.left} نقطة ما فحصتها. تقدر تخلص المهمة حتى لو في نقاط ما تنطبق عليك، بس اكتب السبب في التعليق.` : 'فحصت كل النقاط.'}</p>
              <button className="btn primary" onClick={() => finish(true)}>خلصت هذي المهمة</button></>}
          <div className="sub" style={{ marginTop: 8 }}>{saved}</div>
        </div>)}
    </div>)
}

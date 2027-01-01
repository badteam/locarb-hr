import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, errMsg } from '../lib/supabase'
import { useLang, LANGS } from '../lib/i18n.jsx'
import PHRASES from '../lib/phrases.js'
import { compressImage } from '../lib/compressImage.js'

// «مهام الشفت»: the tasks each person gets after the punch, split by branch + shift + role among those present.
// This is the TEST copy for Sabah Al-Salem (Badr, 1 Jan 2027): invented people and punches in shift_task_people /
// shift_task_punches, never employees or attendance. All reads and writes go through the shift_tasks_* RPCs, which
// refuse mode 'live' for now. Owners and the «shift_tasks_inspect» permission (Manar, Ahmed) open it.
// The phone view shows staff text in the chosen language (ar/en/hi/ne); supervisor and inspector views stay Arabic.

const MODE = 'test'
const BRANCH = '522f7515-f291-40cc-a7cc-c1d744cab02a' // صباح السالم
const DAY = '2027-01-02'                               // the invented test day (a Saturday)
const at = (hm, next) => `${next ? '2027-01-03' : DAY}T${hm}:00+03:00`
export const ROLE = { c: 'كاشير', a: 'مساعد شيف', f: 'شيف', s: 'مشرف', n: 'تنظيف الليل' }
const CAP = 5
// ?as=ravi&only=1 opens one person's phone alone, the way that person sees it (Badr, 1 Jan: «ابي اشوف صفحة كأني موظف كاشير»)
const Q = new URLSearchParams(window.location.search)
const ONLY = Q.get('only') === '1'
const AS = Q.get('as') || ''

// reason lists: the index is what is saved; the server has the same Arabic words for its alerts
export const LISTS = {
  tempBad: ['الباب ما يتسكر زين', 'الثلاجة مليانة زيادة', 'توه انفتح وقت التحميل', 'الجهاز يحتاج صيانة'],
  prodBad: ['منتهي', 'لون الستيكر ما يطابق التاريخ', 'ما عليه ستيكر', 'مفتوح أو مو مغطى'],
  orderBad: ['ناقص صنف', 'الكمية أقل', 'صنف خربان'],
  cashBad: ['الكاش ناقص', 'الكاش زايد'],
  carryNote: ['لقيتها ما انعملت، سويتها', 'انعملت بس ما انسجلت', 'ما قدرت أسويها الحين'],
  leftWhy: ['ضغط طلبات', 'الجهاز خربان', 'ناقص أغراض', 'طلعت بدري بإذن'],
}

// the test day, step by step. Each step is replayed from a clean day so any step can be opened.
const STEPS = [
  { t: '09:55', h: 'الصبح يبصم', s: 'شفت الصبح بصم في صباح السالم. كل واحد يطلع له نصيبه من مهام دوره. Prem على الروستر وما بصم.' },
  { t: '10:05', h: 'واحد من الجابرية', s: 'Anil من الجابرية بصم هنا اليوم، فياخذ مهام صباح السالم، والمهام اللي ما أحد بدأها تنقسم من جديد.' },
  { t: '10:30', h: 'مرت 30 دقيقة', s: 'Prem ما بصم. المشرف يوصله تنبيه، ومهام مساعد الشيف أصلاً عند الخمسة اللي بصموا.' },
  { t: '13:00', h: 'التكات', s: 'تشيلر 3 طلع 9 درجات فانطلب سبب وصورة، ولقوا قطعتين منتهيتين، وواحد نظّف في 5 ثواني. جرّب بنفسك من جوال Anil: باقي عنده الفريزر.' },
  { t: '19:00', h: 'تسليم الشفت', s: 'الصبح يطلع: اللي باقي عنده مهام يختار السبب أول. الليل يبصم، واللي ما انعمل يطلع له بالأصفر.' },
  { t: '04:00', h: 'تنظيف الليل', s: 'الساعة الهادية في صباح السالم. كل واحد من الليل ياخذ بند تنظيف واحد زيادة.' },
  { t: '04:30', h: 'جولة منار وأحمد', s: 'الجولة المفاجئة: افتحوا «المفتش» وشوفوا الصور والتكات السريعة والقراءات الغلط، وأكدوا بعيونكم.' },
]
const MORNING = ['ravi', 'sunita', 'arjun', 'bikash', 'hari', 'kamal', 'sameer', 'rakesh']
const EXTRA_CASHIERS = ['dipak', 'meena']
const EVENING = ['gita', 'rina', 'suraj', 'tek', 'nabin', 'bishal', 'mohan', 'dinesh']

// a plain picture for the «test photo» button (no camera on a computer); the real page will not have it
async function testPicture(label) {
  const c = document.createElement('canvas'); c.width = 480; c.height = 320
  const x = c.getContext('2d')
  x.fillStyle = '#1F6B45'; x.fillRect(0, 0, 480, 320); x.fillStyle = '#fff'; x.font = '28px sans-serif'
  x.fillText('TEST PHOTO', 24, 60); x.font = '20px sans-serif'; x.fillText(String(label).slice(0, 36), 24, 110)
  return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.7))
}
async function stamp(file, line) {
  const img = await createImageBitmap(file)
  const w = Math.min(1280, img.width), h = Math.round(img.height * w / img.width)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d'); x.drawImage(img, 0, 0, w, h)
  x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, h - 40, w, 40); x.fillStyle = '#fff'; x.font = '20px sans-serif'; x.fillText(line, 10, h - 14)
  return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8))
}
// live photos go in the person's own folder (the storage rule allows only that)
async function uploadLive(me, day, runId, blob) {
  const path = `live/${me}/${day}/${runId}-${Date.now()}.jpg`
  const { error } = await supabase.storage.from('shift-tasks').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}
async function upload(runId, blob) {
  const path = `test/${DAY}/${runId}-${Date.now()}.jpg`
  const { error } = await supabase.storage.from('shift-tasks').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}

export default function ShiftTasks() {
  const [st, setSt] = useState(null)
  const [err, setErr] = useState('')
  const [step, setStep] = useState(() => Number(localStorage.getItem('st_step') || 0))
  const [four, setFour] = useState(false)
  const [busy, setBusy] = useState('')
  const [view, setView] = useState('phone')
  const [me, setMe] = useState(AS || 'anil')
  const [lang, setLang] = useState('ar')
  const [real, setReal] = useState(!ONLY) // 2 Jan 2027: the real day first; the test day stays one tap away

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('shift_tasks_state', { p_mode: MODE, p_branch: BRANCH, p_date: DAY })
    if (error) { setErr(errMsg(error)); return null }
    setSt(data); return data
  }, [])
  useEffect(() => { load() }, [load])

  // replay the day from a clean start up to step k
  const runTo = useCallback(async (k, withFour = four) => {
    setBusy('يجهّز اليوم التجريبي…'); setErr('')
    const rpc = async (fn, args) => { const { error } = await supabase.rpc(fn, args); if (error) throw error }
    const runOf = async (code, shift) => {
      const s = await load()
      const tp = s.templates.find((t) => t.code === code && t.shift_key === shift)
      return s.runs.find((r) => r.template_id === tp.id)
    }
    const tick = async (who, code, shift, data, secs, when, pic) => {
      const r = await runOf(code, shift)
      if (!r || r.done_at) return
      const photo = pic ? await upload(r.id, await testPicture(pic)) : null
      await rpc('shift_tasks_tick', { p_mode: MODE, p_run: r.id, p_person: who, p_data: data, p_secs: secs, p_photo: photo, p_at: when })
    }
    try {
      await rpc('shift_tasks_test_reset', { p_branch: BRANCH, p_date: DAY })
      const morning = [...MORNING, ...(withFour ? EXTRA_CASHIERS : [])]
      for (let i = 0; i < morning.length; i++) await rpc('shift_tasks_test_punch', { p_person: morning[i], p_branch: BRANCH, p_date: DAY, p_at: at(`09:${50 + (i % 6)}`) })
      if (k >= 1) await rpc('shift_tasks_test_punch', { p_person: 'anil', p_branch: BRANCH, p_date: DAY, p_at: at('10:05') })
      if (k >= 2) await rpc('shift_tasks_absence', { p_mode: MODE, p_branch: BRANCH, p_date: DAY, p_shift: 'M', p_at: at('10:30') })
      if (k >= 3) {
        const w = at('13:00')
        await tick('ravi', 'c1', 'M', {}, 70, w, 'B2B')
        await tick('ravi', 'c2', 'M', { temps: [4] }, 25, w)
        await tick('sunita', 'c3', 'M', { ok: true }, 45, w)
        await tick('sunita', 'c4', 'M', {}, 160, w, 'باريستا')
        await tick('arjun', 'a1', 'M', { temps: [3, 4, 9, 2, 4], why: { 2: 0 } }, 80, w, 'تشيلر 3')
        await tick('bikash', 'a3', 'M', { ok: false, why: 0, n: 2 }, 140, w, 'منتهي')
        await tick('hari', 'a4', 'M', {}, 5, w, 'ألواح التقطيع')
        await tick('anil', 'a5', 'M', {}, 300, w, 'الشواية')
        await tick('sameer', 'f1', 'M', { ok: true }, 400, w)
        await tick('sameer', 'f2', 'M', { counts: [12, 8, 40, 6, 3] }, 240, w)
      }
      if (k >= 4) {
        const s = await load()
        const out = [...morning, 'anil']
        for (let i = 0; i < out.length; i++) {
          const open = s.runs.some((r) => r.person === out[i] && !r.done_at)
          await rpc('shift_tasks_checkout', { p_mode: MODE, p_person: out[i], p_date: DAY, p_reason: open ? i % 3 : null, p_at: at('19:00') })
        }
        for (let i = 0; i < EVENING.length; i++) await rpc('shift_tasks_test_punch', { p_person: EVENING[i], p_branch: BRANCH, p_date: DAY, p_at: at(`18:5${i}`) })
      }
      if (k >= 5) {
        await rpc('shift_tasks_night', { p_mode: MODE, p_branch: BRANCH, p_date: DAY })
        const w = at('04:00', true)
        await tick('gita', 'c2', 'E', { temps: [5] }, 20, w)
        const s = await load()
        const n1 = s.runs.find((r) => s.templates.find((t) => t.id === r.template_id)?.code === 'n1')
        const n2 = s.runs.find((r) => s.templates.find((t) => t.id === r.template_id)?.code === 'n2')
        if (n1?.person) await tick(n1.person, 'n1', 'E', {}, 900, w, 'دهون')
        if (n2?.person) await tick(n2.person, 'n2', 'E', {}, 12, w, n2.photo_needed ? 'فرن' : null)
      }
      setStep(k); localStorage.setItem('st_step', String(k))
      await load()
    } catch (e) { setErr(errMsg(e)) } finally { setBusy('') }
  }, [four, load])

  // a fresh test day (nobody punched yet): replay it to the current step first, so every phone has its tasks
  const auto = useRef(false)
  useEffect(() => {
    if (st && !auto.current && !st.punches.length) { auto.current = true; runTo(step) }
  }, [st, step, runTo])

  if (real) return <LiveAdmin onTest={() => setReal(false)} />
  if (!st) return <div className="page"><div className="card">{err || 'جاري التحميل…'}</div></div>
  if (ONLY) return (
    <div className="page st-page">
      <style>{ST_CSS}</style>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <a className="btn" href="?">رجوع للتجربة كاملة</a>
        <span className="sub">{busy || `نسخة تجربة، الأسماء مخترعة · الساعة ${STEPS[step].t}`}</span>
      </div>
      {err && <p className="error">{err}</p>}
      <Phone key={me} st={st} me={me} setMe={setMe} lang={lang} setLang={setLang} reload={load} step={step} only />
    </div>
  )
  return (
    <div className="page st-page">
      <style>{ST_CSS}</style>
      <section className="card st-head">
        <div className="row" style={{ gap: 6, marginBottom: 6 }}><button type="button" className="btn" onClick={() => setReal(true)}>اليوم الحقيقي في الفروع</button></div>
        <h1>مهام الشفت: يوم تجربة في صباح السالم</h1>
        <p className="sub">نسخة تجربة: الأسماء والبصمات مخترعة. ما يوصل شي لأي موظف، ولا يتغير شي في الحضور أو الرواتب.</p>
        <div className="st-steps" role="tablist" aria-label="خطوات اليوم">
          {STEPS.map((s, k) => (
            <button key={k} type="button" className={'st-step' + (k === step ? ' on' : '')} aria-current={k === step} disabled={!!busy} onClick={() => runTo(k)}>
              <b>{s.t}</b><span>{s.h}</span>
            </button>
          ))}
        </div>
        <p>{busy || STEPS[step].s}</p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="sub">كاشير الصبح:</span>
          {[false, true].map((f) => <button key={String(f)} type="button" className={'btn' + (four === f ? ' primary' : '')} disabled={!!busy} onClick={() => { setFour(f); runTo(step, f) }}>{f ? '4 كاشير' : '2 كاشير'}</button>)}
        </div>
        {err && <p className="error">{err}</p>}
      </section>
      <nav className="st-tabs" role="tablist">
        {[['phone', 'جوال الموظف'], ['sup', 'المشرف'], ['insp', 'المفتش: منار وأحمد']].map(([v, l]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={'btn' + (view === v ? ' primary' : '')} onClick={() => setView(v)}>{l}</button>
        ))}
      </nav>
      {view === 'phone' && <Phone key={me} st={st} me={me} setMe={setMe} lang={lang} setLang={setLang} reload={load} step={step} />}
      {view === 'sup' && <Supervisor st={st} />}
      {view === 'insp' && <Inspector st={st} reload={load} step={step} />}
    </div>
  )
}

// ---------- the staff phone ----------
function Phone({ st, me, setMe, lang, setLang, reload, step, only = false }) {
  // shadows the portal tr(): staff text in the language picked here (the checker reads these calls)
  const tr = useCallback((ar, p = {}) => String(lang === 'ar' ? ar : PHRASES[ar]?.[lang] ?? ar).replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? '')), [lang])
  const tpl = useMemo(() => Object.fromEntries(st.templates.map((t) => [t.id, t])), [st.templates])
  const person = st.people.find((p) => p.key === me)
  const punch = st.punches.find((p) => p.person === me)
  const mine = st.runs.filter((r) => r.person === me).sort((a, b) => (tpl[a.template_id].role_key === 'n') - (tpl[b.template_id].role_key === 'n') || a.sort - b.sort)
  const done = mine.filter((r) => r.done_at).length
  const pts = mine.filter((r) => r.done_at).reduce((s, r) => s + 10 + (r.photo_path ? 5 : 0), 0)
  const left = mine.length - done
  const [why, setWhy] = useState('')
  const [err, setErr] = useState('')
  const dir = LANGS.find((l) => l.code === lang)?.dir || 'rtl'

  // the test punch from the person's own phone (the real page gets the punch from the fingerprint machine)
  const punchIn = async () => {
    const { error } = await supabase.rpc('shift_tasks_test_punch', { p_person: me, p_branch: BRANCH, p_date: DAY, p_at: at(STEPS[step].t, step >= 5) })
    if (error) setErr(errMsg(error)); else { setErr(''); reload() }
  }
  const checkout = async () => {
    if (left && why === '') { setErr(tr('اختر السبب أول')); return }
    const { error } = await supabase.rpc('shift_tasks_checkout', { p_mode: MODE, p_person: me, p_date: DAY, p_reason: left ? Number(why) : null, p_at: at(STEPS[step].t, step >= 5) })
    if (error) setErr(errMsg(error)); else { setErr(''); reload() }
  }
  // «شوف كأنك كاشير»: the first person of that role who is in the branch now
  const pickRole = (rk) => {
    const here = st.punches.filter((p) => !p.out_at).map((p) => p.person)
    const ppl = st.people.filter((p) => p.role_key === rk)
    const k = (ppl.find((p) => here.includes(p.key)) || ppl[0])?.key
    if (k) setMe(k)
  }
  return (
    <div className={'st-grid' + (only ? ' st-only' : '')}>
      <div>
        {!only && (
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            <span className="sub">شوف كأنك:</span>
            {['c', 'a', 'f', 's'].map((rk) => <button key={rk} type="button" className={'btn' + (person?.role_key === rk ? ' primary' : '')} onClick={() => pickRole(rk)}>{ROLE[rk]}</button>)}
            <a className="btn" href={`?as=${encodeURIComponent(me)}&only=1`}>افتح شاشة {person?.name} بس</a>
          </div>
        )}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {!only && <select className="input" value={me} onChange={(e) => setMe(e.target.value)} aria-label="الموظف" style={{ width: 'auto' }}>
            {st.people.map((p) => <option key={p.key} value={p.key}>{p.name}: {ROLE[p.role_key]}، {p.shift_key === 'M' ? 'صبح' : 'ليل'}{p.home !== 'صباح السالم' ? '، من ' + p.home : ''}</option>)}
          </select>}
          <div className="row" style={{ gap: 4 }} role="group" aria-label="اللغة">
            {LANGS.map((l) => <button key={l.code} type="button" className={'btn' + (lang === l.code ? ' primary' : '')} aria-pressed={lang === l.code} onClick={() => setLang(l.code)}>{l.name}</button>)}
          </div>
        </div>
        <div className="st-phone" dir={dir} lang={lang}>
          <div className="st-ph-top">
            <b>{person?.name} · {tr('مهامي اليوم')}</b>
            {person && punch && person.branch_id !== BRANCH && <div className="sub">{tr('تغطي اليوم في صباح السالم')}</div>}
            <div className="sub">{tr('خلصت {a} من {b}', { a: done, b: mine.length })} · {tr('نقاطك اليوم: {p}', { p: pts })}</div>
            <div className="st-prog"><i style={{ width: `${mine.length ? done / mine.length * 100 : 0}%` }} /></div>
          </div>
          <div className="st-ph-body">
            {!punch ? <div className="st-cheer">{tr('ما بصمت للحين. المهام تطلع بعد البصمة.')}
                <div style={{ marginTop: 8 }}><button type="button" className="btn primary" onClick={punchIn}>{tr('ابصم الحين (بصمة تجربة)')}</button></div>
                {err && <p className="error">{err}</p>}</div>
              : punch.out_at ? <div className="st-cheer">{tr('سجّلت خروج. شكراً على شغلك اليوم.')}</div>
              : <div className="st-cheer">{left === 0 ? tr('يعطيك العافية، خلصت كل مهامك.') : left === 1 ? tr('باقي لك مهمة وحدة بس.') : tr('باقي {n} مهام، كمّل.', { n: left })}</div>}
            {mine.map((r, i) => <TaskCard key={r.id} r={r} t={tpl[r.template_id]} n={i + 1} tr={tr} lang={lang} me={me} active={!!punch && !punch.out_at} reload={reload} step={step} />)}
            {punch && !punch.out_at && (
              <div className="st-task">
                {left > 0 && <label className="field"><span>{tr('باقي عندك مهام. ليش ما خلصت؟')}</span>
                  <select className="input" value={why} onChange={(e) => setWhy(e.target.value)}><option value="">{tr('اختر')}</option>
                    {LISTS.leftWhy.map((x, k) => <option key={k} value={k}>{tr(x)}</option>)}</select></label>}
                <button type="button" className="btn" onClick={checkout}>{tr('سجّل خروج')}</button>
                {err && <p className="error">{err}</p>}
              </div>
            )}
          </div>
        </div>
      </div>
      {!only && <div className="card">
        <h2>وش تشوف هنا</h2>
        <ul>
          <li><b>الحرارة</b> من قائمة أرقام والحد مكتوب. برا الحد لازم سبب وصورة.</li>
          <li><b>المنتجات</b> سليم أو فيه مشكلة، والمشكلة تطلب سبب وعدد وصورة.</li>
          <li><b>الصورة</b> من الكاميرا الحين بس، وينكتب عليها الوقت والفرع والاسم. بعض مهام النظافة تطلب صورة مفاجئة.</li>
          <li><b>الخروج</b> وباقي مهام يطلب السبب أول، والشفت الجاي يشوفها بالأصفر.</li>
          <li><b>سرعة التك</b> تنحسب، وما تبين للموظف. تشوفها منار وأحمد بس.</li>
        </ul>
        <p className="sub">الأسباب والأرقام والصور المطلوبة يتأكد منها النظام نفسه، مو الجوال بس. إن الصورة من الكاميرا الحين، ووقت التك، يتشيك في الجوال. على الكمبيوتر ما فيه كاميرا، فزر «صورة تجربة» يحط صورة بدالها، وهالزر ما يكون في النسخة الحقيقية. ترجمة الهندي والنيبالي تحتاج أحد من الشباب يتأكد منها.</p>
      </div>}
    </div>
  )
}

// One task on a phone. live = { day, branch } for the real staff page (/my-tasks); without it, the test day.
export function TaskCard({ r, t, n, tr, lang, me, active, reload, step, live }) {
  const [d, setD] = useState({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const opened = useRef(null)
  const title = t.title?.[lang] || t.title?.ar
  const eq = t.cfg?.eq || []
  const outOf = (e, v) => v != null && (v < e.ok_min || v > e.ok_max)
  const bad = (t.kind === 'temp' && eq.some((e, k) => outOf(e, d.temps?.[k]))) || (t.kind === 'okbad' && d.ok === false)
  const needPhoto = t.photo_rule === 'always' || (t.photo_rule === 'random' && r.photo_needed) || ((t.photo_rule === 'ifbad' || t.kind === 'temp') && bad)
  const touch = () => { if (!opened.current) opened.current = Date.now() }
  const set = (k, v) => { touch(); setD((x) => ({ ...x, [k]: v })) }
  const setAt = (k, i, v) => { touch(); setD((x) => { const a = Array.isArray(x[k]) ? [...x[k]] : []; a[i] = v; return { ...x, [k]: a } }) }
  const setWhyAt = (i, v) => { touch(); setD((x) => ({ ...x, why: { ...(x.why || {}), [i]: v } })) }

  const pick = async (file, test) => {
    setErr('')
    try {
      let blob
      if (test) blob = await testPicture(title)
      else {
        if (!file) return
        if (Date.now() - file.lastModified > 3 * 60 * 1000) { setErr(tr('هذي صورة قديمة. صوّر الحين من الكاميرا.')); return }
        blob = await stamp(await compressImage(file, 'photo'), `${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kuwait' })} · ${live ? live.branch : 'Sabah Al-Salem'} · ${live ? live.name || '' : me}${live ? '' : ' · TEST'}`)
      }
      setBusy(true)
      const path = live ? await uploadLive(me, live.day, r.id, blob) : await upload(r.id, blob)
      set('photo', path)
    } catch (e) { setErr(errMsg(e)) } finally { setBusy(false) }
  }
  const finish = async () => {
    setErr('')
    const ready = (t.kind !== 'temp' || eq.every((e, k) => d.temps?.[k] != null && (!outOf(e, d.temps[k]) || d.why?.[k] != null)))
      && (t.kind !== 'okbad' || d.ok === true || (d.ok === false && d.why != null && (!t.cfg?.count || d.n)))
      && (t.kind !== 'count' || (t.cfg?.items || []).every((x, k) => d.counts?.[k] != null))
      && (!r.carried || d.carry != null) && (!needPhoto || d.photo)
    if (!ready) { setErr(tr('اختر كل الخانات أول')); return }
    const { photo, ...data } = d
    setBusy(true)
    const secs = opened.current ? Math.round((Date.now() - opened.current) / 1000) : null
    const { error } = await supabase.rpc('shift_tasks_tick', live
      ? { p_mode: 'live', p_run: r.id, p_person: null, p_data: data, p_secs: secs, p_photo: photo || null, p_at: null }
      : { p_mode: MODE, p_run: r.id, p_person: me, p_data: data, p_secs: secs, p_photo: photo || null, p_at: at(STEPS[step].t, step >= 5) })
    setBusy(false)
    if (error) setErr(errMsg(error)); else reload()
  }
  const sel = (value, onChange, opts, ph) => (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}>
      <option value="">{ph}</option>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>)
  const nums = (min, max, unit) => { const o = []; for (let v = max; v >= min; v--) o.push([v, `${v}${unit}`]); return o }
  const listOpts = (key) => LISTS[key].map((x, k) => [k, tr(x)])
  const x = r.data || {}

  return (
    <div className={'st-task' + (r.done_at ? ' done' : '')} onClick={touch}>
      <div className="st-tt"><span className="st-num">{n}</span><span>{title}</span></div>
      {t.cfg?.codes?.length > 0 && <div className="sub ltr" style={{ fontSize: 12 }}>{t.cfg.codes.join(' · ')}</div>}
      <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
        {t.role_key === 'n' && <span className="chip">{tr('تنظيف الليل')}</span>}
        {t.photo_rule === 'always' && <span className="chip">{tr('لازم صورة من الكاميرا')}</span>}
        {t.photo_rule === 'random' && r.photo_needed && <span className="chip st-warn">{tr('صورة مفاجئة: صوّرها هالمرة')}</span>}
      </div>
      {r.carried && <div className="st-carry">{tr('ما انعملت في الشفت اللي قبل ({r}). اختر وش لقيت:', { r: tr(LISTS.leftWhy[r.prev_reason] || '') })}</div>}
      {r.done_at ? (
        <div className="row" style={{ gap: 4, flexWrap: 'wrap' }}>
          {t.kind === 'temp' && eq.map((e, k) => <span key={k} className={'chip ' + (outOf(e, x.temps?.[k]) ? 'st-bad' : 'st-ok')}>{e.n?.[lang] || e.n?.ar}: {x.temps?.[k]}°</span>)}
          {t.kind === 'okbad' && <span className={'chip ' + (x.ok ? 'st-ok' : 'st-bad')}>{x.ok ? tr('سليم') : tr(LISTS[t.cfg.list][x.why]) + (x.n ? ` · ${x.n}` : '')}</span>}
          {t.kind === 'count' && (t.cfg.items || []).map((it, k) => <span key={k} className="chip">{it[lang] || it.ar}: {x.counts?.[k]}</span>)}
          {r.photo_path && <span className="chip st-ok">{tr('صورة')}</span>}
          <span className="chip st-ok">{tr('تم')}</span>
        </div>
      ) : active && (
        <>
          {r.carried && sel(d.carry, (v) => set('carry', v), listOpts('carryNote'), tr('اختر'))}
          {t.kind === 'temp' && eq.map((e, k) => (
            <div key={k}>
              <label className="field"><span>{e.n?.[lang] || e.n?.ar}{e.code ? ` (${e.code})` : ''} · {tr('المطلوب {r}', { r: e.ok_min <= -25 ? `≤ ${e.ok_max}°C` : `${e.ok_min} – ${e.ok_max}°C` })}</span>
                {sel(d.temps?.[k], (v) => setAt('temps', k, v), nums(e.min, e.max, '°C'), tr('اختر'))}</label>
              {outOf(e, d.temps?.[k]) && <><p className="error">{tr('الحرارة برا الحد: اختر السبب وصوّر الجهاز.')}</p>{sel(d.why?.[k], (v) => setWhyAt(k, v), listOpts('tempBad'), tr('السبب'))}</>}
            </div>))}
          {t.kind === 'okbad' && (
            <>
              <div className="row" style={{ gap: 6 }}>
                <button type="button" className={'btn' + (d.ok === true ? ' primary' : '')} onClick={() => setD((v) => ({ ...v, ok: true, why: null, n: null }))}>{tr('سليم')}</button>
                <button type="button" className={'btn' + (d.ok === false ? ' danger' : '')} onClick={() => set('ok', false)}>{tr('فيه مشكلة')}</button>
              </div>
              {d.ok === false && sel(d.why, (v) => set('why', v), listOpts(t.cfg.list), tr('السبب'))}
              {d.ok === false && t.cfg?.count && <label className="field"><span>{tr('كم قطعة؟')}</span>{sel(d.n, (v) => set('n', v), Array.from({ length: 20 }, (_, k) => [k + 1, String(k + 1)]), tr('اختر'))}</label>}
            </>)}
          {t.kind === 'count' && (t.cfg.items || []).map((it, k) => <label key={k} className="field"><span>{it[lang] || it.ar}</span>{sel(d.counts?.[k], (v) => setAt('counts', k, v), nums(0, 60, ''), tr('اختر'))}</label>)}
          {needPhoto && (
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <label className="btn primary">{tr('صوّر الحين')}<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; pick(f) }} /></label>
              {!live && <button type="button" className="btn" onClick={() => pick(null, true)}>{tr('صورة تجربة')}</button>}
              {d.photo && <span className="chip st-ok">{tr('صورة')}</span>}
            </div>)}
          <textarea className="input" rows={1} placeholder={tr('ملاحظة للشفت (لو فيه)')} value={d.note || ''} onChange={(e) => set('note', e.target.value)} />
          <button type="button" className="btn primary" disabled={busy} onClick={finish}>{tr('تم')}</button>
          {err && <p className="error">{err}</p>}
        </>
      )}
    </div>
  )
}

// ---------- the real day in the 5 restaurants (owners, Manar, Ahmed) ----------
const LIVE_BRANCHES = [
  ['522f7515-f291-40cc-a7cc-c1d744cab02a', 'صباح السالم'], ['95a306d3-c849-4da6-897c-582388b341cf', 'الجابرية'],
  ['772c842c-9f91-45c9-9527-0730888646c4', 'المهبولة'], ['56323d02-ff09-4c9d-b72b-4b0259d82aa8', 'العارضيه'],
  ['7eba4ec9-85ae-499c-877f-f8d054dfd869', 'الجهراء'],
]
const kuwaitDay = () => new Date(Date.now() + 3 * 3600000 - 4 * 3600000).toISOString().slice(0, 10) // a night past midnight stays on its day
function LiveAdmin({ onTest }) {
  const [branch, setBranch] = useState(LIVE_BRANCHES[0][0])
  const [day, setDay] = useState(kuwaitDay)
  const [view, setView] = useState('sup')
  const [st, setSt] = useState(null)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('shift_tasks_state', { p_mode: 'live', p_branch: branch, p_date: day })
    if (error) { setErr(errMsg(error)); setSt(null) } else { setErr(''); setSt(data) }
  }, [branch, day])
  useEffect(() => { load(); const id = setInterval(load, 60000); return () => clearInterval(id) }, [load])
  const name = LIVE_BRANCHES.find((b) => b[0] === branch)?.[1]
  return (
    <div className="page st-page">
      <style>{ST_CSS}</style>
      <section className="card st-head">
        <div className="row" style={{ gap: 6, marginBottom: 6 }}><button type="button" className="btn" onClick={onTest}>يوم التجربة</button></div>
        <h1>مهام الشفت: {name}</h1>
        <p className="sub">المهام الحقيقية من بصمات الموظفين. {st?.live ? `شغالة من ${new Date(st.live.live_from).toLocaleString('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.` : 'هذا الفرع مو شغال.'}</p>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {LIVE_BRANCHES.map(([id, n]) => <button key={id} type="button" className={'btn' + (branch === id ? ' primary' : '')} onClick={() => setBranch(id)}>{n}</button>)}
          <input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} style={{ width: 'auto' }} aria-label="اليوم" />
        </div>
        {err && <p className="error">{err}</p>}
      </section>
      <nav className="st-tabs" role="tablist">
        {[['sup', 'المشرف'], ['insp', 'المفتش: منار وأحمد']].map(([v, l]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={'btn' + (view === v ? ' primary' : '')} onClick={() => setView(v)}>{l}</button>
        ))}
      </nav>
      {st && view === 'sup' && <Supervisor st={st} branch={branch} live />}
      {st && view === 'insp' && <Inspector st={st} reload={load} step={6} mode="live" live />}
    </div>
  )
}

// ---------- supervisor (Arabic) ----------
function Supervisor({ st, branch = BRANCH, live = false }) {
  const tpl = Object.fromEntries(st.templates.map((t) => [t.id, t]))
  const name = (k) => st.people.find((p) => p.key === k)?.name || k
  const shift = st.punches.some((p) => p.shift_key === 'E') ? 'E' : 'M'
  const inNow = st.punches.filter((p) => p.shift_key === shift && !p.out_at)
  const runs = st.runs.filter((r) => r.shift_key === shift)
  const pct = runs.length ? Math.round(runs.filter((r) => r.done_at).length / runs.length * 100) : 0
  const loose = runs.filter((r) => !r.person && !r.done_at && !r.closed && inNow.length)
  return (
    <div className="st-grid">
      <section className="card">
        <h2>تنبيهات المشرف</h2>
        <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
          <div className="st-kpi"><b>{pct}%</b><span>من مهام {shift === 'M' ? 'الصبح' : 'الليل'} خلصت</span></div>
          <div className="st-kpi"><b>{st.alerts.length}</b><span>تنبيه</span></div>
        </div>
        {loose.length > 0 && <p className="st-alert bad">{loose.length} من المهام ما لها أحد: الموجودين وصلوا 5 مهام. المشرف يعطيها لأحد أو يسويها.</p>}
        {st.alerts.length === 0 ? <p className="empty">ما فيه تنبيهات للحين.</p> : st.alerts.map((a) => <p key={a.id} className={'st-alert ' + a.level}>{new Date(a.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuwait' })} · {a.body}</p>)}
      </section>
      <section className="card">
        <h2>مين موجود الحين</h2>
        <table className="table"><thead><tr><th>الدور</th><th>بصم</th><th>الأسماء (خلص من عنده)</th></tr></thead><tbody>
          {['c', 'a', 'f', 's'].map((role) => {
            const exp = st.people.filter((p) => (live || p.branch_id === branch) && p.shift_key === shift && p.role_key === role && p.rostered).length
            const here = inNow.filter((p) => st.people.find((x) => x.key === p.person)?.role_key === role)
            return <tr key={role}><td>{ROLE[role]}</td><td>{here.length} من {exp}</td><td>{here.map((p) => {
              const all = st.runs.filter((r) => r.person === p.person); const dn = all.filter((r) => r.done_at).length
              const x = st.people.find((q) => q.key === p.person)
              return <span key={p.person} className="chip">{name(p.person)}{x && x.branch_id !== branch ? ` (من ${x.home})` : ''} {dn}/{all.length}</span>
            })}</td></tr>
          })}
        </tbody></table>
        <p className="sub">{live ? 'العدد المطلوب من روستر HR لهذا اليوم. اللي ما بصم بعد 30 دقيقة من بداية دوامه يطلع في التنبيهات باسمه.' : 'العدد المطلوب من روستر التجربة.'}</p>
        <h3>مهام آخر الشفت أو اللي راحت للشفت الجاي</h3>
        <ul>{st.runs.filter((r) => r.closed).map((r) => <li key={r.id}>{tpl[r.template_id]?.title?.ar} · {name(r.left_by)} · {LISTS.leftWhy[r.left_reason]}</li>)}</ul>
      </section>
    </div>
  )
}

// ---------- inspector: Manar and Ahmed (Arabic) ----------
function Inspector({ st, reload, step, mode = MODE, live = false }) {
  const [urls, setUrls] = useState({})
  const tpl = Object.fromEntries(st.templates.map((t) => [t.id, t]))
  const name = (k) => st.people.find((p) => p.key === k)?.name || k || 'ما أحد'
  const done = st.runs.filter((r) => r.done_at)
  const outOf = (r) => tpl[r.template_id]?.kind === 'temp' && (tpl[r.template_id].cfg.eq || []).some((e, k) => { const v = r.data?.temps?.[k]; return v < e.ok_min || v > e.ok_max })
  const list = [
    ...done.filter((r) => r.fast).map((r) => [r, `تك سريع: ${r.secs} ثانية`, 'warn']),
    ...done.filter(outOf).map((r) => [r, 'حرارة برا الحد', 'bad']),
    ...done.filter((r) => r.data?.ok === false).map((r) => [r, 'منتج فيه مشكلة', 'bad']),
    ...st.runs.filter((r) => r.carried).map((r) => [r, 'ما انعملت في الصبح', 'warn']),
  ]
  const paths = useMemo(() => done.filter((r) => r.photo_path).map((r) => r.photo_path), [done])
  useEffect(() => {
    if (!paths.length) return
    supabase.storage.from('shift-tasks').createSignedUrls(paths, 3600).then(({ data }) => setUrls(Object.fromEntries((data || []).map((x) => [x.path, x.signedUrl]))))
  }, [paths.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  const [err, setErr] = useState('')
  const mark = async (id, ok) => { const { error } = await supabase.rpc('shift_tasks_inspect', { p_mode: mode, p_run: id, p_ok: ok }); setErr(error ? errMsg(error) : ''); reload() }
  if (!live && step < 6) return <section className="card"><h2>الجولة لسه ما وصلت</h2><p>اختار خطوة «جولة منار وأحمد» فوق. الجولة تمر صباح السالم حوالي 4 الفجر.</p></section>
  return (
    <section className="card">
      <h2>شيكوا على هذي بعيونكم أول</h2>
      <p className="sub">كل سطر تأكدون منه في المكان نفسه: مطابق أو مو مطابق. الموظف ما يشوف علامة «تك سريع».</p>
      {err && <p className="error">{err}</p>}
      <table className="table"><thead><tr><th>المهمة</th><th>مين ومتى</th><th>ليش</th><th>تأكيدكم</th></tr></thead><tbody>
        {list.map(([r, why, lvl], i) => (
          <tr key={r.id + i}>
            <td>{tpl[r.template_id]?.title?.ar}</td>
            <td>{r.done_at ? `${name(r.done_by)} · ${new Date(r.done_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kuwait' })}` : `من ${name(r.prev_by)} الصبح، صارت عند ${name(r.person)}`}</td>
            <td><span className={'chip st-' + (lvl === 'bad' ? 'bad' : 'warn')}>{why}</span></td>
            <td><div className="row" style={{ gap: 4 }}>
              <button type="button" className={'btn' + (r.inspect?.ok === true ? ' primary' : '')} onClick={() => mark(r.id, true)}>مطابق</button>
              <button type="button" className={'btn' + (r.inspect?.ok === false ? ' danger' : '')} onClick={() => mark(r.id, false)}>مو مطابق</button>
            </div></td>
          </tr>))}
      </tbody></table>
      <h3>الصور</h3>
      <div className="st-thumbs">{done.filter((r) => r.photo_path).map((r) => urls[r.photo_path]
        ? <img key={r.id} src={urls[r.photo_path]} alt={tpl[r.template_id]?.title?.ar || ''} />
        : <span key={r.id} className="chip">{tpl[r.template_id]?.title?.ar}</span>)}</div>
    </section>
  )
}

export const ST_CSS = `
.st-page{display:grid;gap:12px}
.st-head h1{font-size:clamp(22px,4vw,32px);line-height:1.15;margin:0 0 6px}
.st-steps{display:flex;gap:8px;overflow-x:auto;padding:8px 0;scroll-snap-type:x mandatory}
.st-step{flex:none;scroll-snap-align:start;min-width:150px;text-align:start;border:1px solid var(--line);background:var(--card);border-radius:12px;padding:8px 12px;min-height:44px}
.st-step b{display:block;font-size:18px}.st-step span{font-size:13px;color:var(--muted)}
.st-step.on{background:var(--green);color:#fff;border-color:var(--green)}.st-step.on span{color:#fff}
.st-tabs{display:flex;gap:6px;overflow-x:auto}
.st-grid{display:grid;grid-template-columns:minmax(0,400px) minmax(0,1fr);gap:16px;align-items:start}
@media(max-width:860px){.st-grid{grid-template-columns:minmax(0,1fr)}}
.st-only{grid-template-columns:minmax(0,440px);justify-content:center}
.st-phone{border:10px solid #1b2420;border-radius:32px;overflow:hidden;background:var(--card);max-width:400px}
.st-ph-top{background:var(--green);color:#fff;padding:12px}.st-ph-top .sub{color:#fff;opacity:.9}
.st-prog{height:8px;background:#ffffff40;border-radius:8px;margin-top:8px;overflow:hidden}.st-prog i{display:block;height:100%;background:#fff}
.st-ph-body{padding:10px;display:grid;gap:10px;max-height:680px;overflow-y:auto}
.st-cheer{background:var(--green-soft);color:var(--green-ink);border-radius:10px;padding:10px;text-align:center;font-weight:600}
.st-task{border:1px solid var(--line);border-radius:12px;padding:10px;display:grid;gap:8px;background:var(--bg)}
.st-task.done{background:var(--ok-bg);border-color:transparent}
.st-tt{display:flex;gap:8px;font-weight:600}.st-num{flex:none;width:26px;height:26px;border-radius:50%;background:var(--green);color:#fff;display:grid;place-items:center;font-size:13px}
.st-carry{background:var(--amber-bg);color:var(--amber);border-radius:8px;padding:6px 8px;font-size:13px}
.chip.st-ok{background:var(--ok-bg);color:var(--ok)}.chip.st-bad{background:var(--red-bg);color:var(--red)}.chip.st-warn{background:var(--amber-bg);color:var(--amber)}
.st-alert{border-radius:10px;padding:8px 10px;background:var(--amber-bg);color:var(--amber);margin:6px 0}
.st-alert.bad{background:var(--red-bg);color:var(--red)}.st-alert.info{background:var(--ok-bg);color:var(--ok)}
.st-kpi{border:1px solid var(--line);border-radius:12px;padding:8px 12px}.st-kpi b{font-size:26px;display:block}.st-kpi span{font-size:13px;color:var(--muted)}
.st-thumbs{display:flex;gap:6px;flex-wrap:wrap}.st-thumbs img{width:96px;height:96px;object-fit:cover;border-radius:8px}
`

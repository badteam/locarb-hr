import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, errMsg, todayKuwait, fmtTime } from '../lib/supabase'
import { currentPosition } from '../lib/geo'
import Icon from '../components/Icon.jsx'

// «جولات المشرفين» (TEST copy, 1 Jan 2027, Badr «جهزها»): Manar and Ahmed Hamed's field visits on one screen.
// A visit opens only with a photo from the live camera plus the phone's location inside the branch, and closes only when
// every check is answered and a second photo is taken inside the branch. The server checks the distance and the upload
// time (sv_rounds_* RPCs, tables sv_rounds / sv_round_alerts). Owners only for now; in the test the owner acts for the
// supervisor. Nothing here touches «مهام الشفت» or attendance, and nothing is sent to staff.

const MODE = 'test'
const LATE_MIN = 20
const SV_ERR = {
  'write what the problem is': 'اكتب وش المشكلة.',
  'photo of the problem needed': 'صوّر المشكلة.',
  'the photo was not uploaded': 'الصورة ما انرفعت. صوّر مرة ثانية.',
  'arrive first': 'سجّل الوصول أول.',
  'visit closed': 'الزيارة انقفلت.',
  'not allowed': 'هالصفحة للملاك بس في التجربة.',
  'location needed': 'الموقع ما وصل. شغّل الموقع للمتصفح.',
}
const say = (e) => {
  const m = String(e?.message || e || '')
  const k = Object.keys(SV_ERR).find((x) => m.includes(x))
  return k ? SV_ERR[k] : errMsg(e)
}
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00+03:00'); x.setDate(x.getDate() + n); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait' }).format(x) }
const dayName = (d) => new Intl.DateTimeFormat('ar-KW', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kuwait', numberingSystem: 'latn' }).format(new Date(d + 'T12:00:00+03:00'))
const mins = (a, b) => Math.round((new Date(b) - new Date(a)) / 60000)

function status(r, now, today) {
  if (r.closed_at) return { k: 'done', cls: 'ok', t: 'تمت' }
  if (r.arrived_at) return { k: 'on', cls: 'blue', t: 'شغالة' }
  if (r.visit_date < today) return { k: 'missed', cls: 'red', t: 'ما انعملت' }
  if (r.visit_date > today) return { k: 'later', cls: 'gray', t: 'باقية' }
  const late = mins(r.due_at, now)
  if (late > LATE_MIN) return { k: 'late', cls: 'red', t: `متأخرة ${late} د` }
  if (late >= -30) return { k: 'now', cls: 'amber', t: 'وقتها الحين' }
  return { k: 'later', cls: 'gray', t: 'باقية' }
}

// a photo from the live camera, stamped with place, time and distance; falls back to the phone's camera picker
function Camera({ place, onDone, onCancel }) {
  const video = useRef(null)
  const [stream, setStream] = useState(null)
  const [camErr, setCamErr] = useState('')
  const [pos, setPos] = useState(null)
  useEffect(() => {
    let s = null, dead = false
    currentPosition().then((p) => { if (!dead) setPos(p) })
    navigator.mediaDevices?.getUserMedia?.({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
      .then((st) => { if (dead) { st.getTracks().forEach((t) => t.stop()); return } s = st; setStream(st); if (video.current) video.current.srcObject = st })
      .catch(() => setCamErr('الكاميرا ما انفتحت هنا. اسمح للكاميرا من إعدادات المتصفح، أو صوّر من زر الجوال تحت (تنحسب «من ملف»).'))
    if (!navigator.mediaDevices?.getUserMedia) setCamErr('المتصفح ما يفتح الكاميرا مباشرة. صوّر من زر الجوال تحت (تنحسب «من ملف»).')
    return () => { dead = true; s?.getTracks().forEach((t) => t.stop()) }
  }, [])
  useEffect(() => { if (video.current && stream) video.current.srcObject = stream }, [stream])

  const stampLine = () => `${place} · ${new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', dateStyle: 'short', timeStyle: 'short' }).format(new Date())}${pos && !pos.error ? ` · GPS ±${pos.accuracy}m` : ''}`
  const draw = async (src, w0, h0) => {
    const w = Math.min(1280, w0), h = Math.round(h0 * w / w0)
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const x = c.getContext('2d'); x.drawImage(src, 0, 0, w, h)
    x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(0, h - 44, w, 44); x.fillStyle = '#fff'; x.font = '22px sans-serif'; x.textAlign = 'right'; x.direction = 'rtl'
    x.fillText(stampLine(), w - 12, h - 15)
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8))
  }
  const snap = async () => {
    const v = video.current
    if (!v?.videoWidth) return
    const blob = await draw(v, v.videoWidth, v.videoHeight)
    onDone({ blob, live: true, pos })
  }
  const fromFile = async (f) => {
    if (!f) return
    const img = await createImageBitmap(f)
    onDone({ blob: await draw(img, img.width, img.height), live: false, pos })
  }
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, background: '#111', color: '#fff' }}>
      {!camErr && <video ref={video} autoPlay playsInline muted style={{ width: '100%', borderRadius: 10, background: '#000', minHeight: 200 }} />}
      {camErr && <div className="error">{camErr}</div>}
      <div className="sub" style={{ color: '#ddd' }}>
        {!pos ? 'يحدد الموقع…' : pos.error ? pos.error : `الموقع جاهز، الدقة ±${pos.accuracy} م`}
      </div>
      <div className="row" style={{ gap: 8 }}>
        {!camErr && <button type="button" className="btn primary grow" disabled={!stream || !pos} onClick={snap}><Icon name="camera" /> صوّر</button>}
        {camErr && <label className="btn primary grow"><Icon name="camera" /> صوّر من الجوال<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; fromFile(f) }} /></label>}
        <button type="button" className="btn" onClick={onCancel}>إلغاء</button>
      </div>
    </div>
  )
}

async function upload(roundId, kind, blob) {
  const path = `test/${roundId}/${kind}-${Date.now()}.jpg`
  const { error } = await supabase.storage.from('sv-rounds').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error) throw error
  return path
}

function Thumb({ url, label }) {
  if (!url) return null
  return <a href={url} target="_blank" rel="noreferrer" style={{ display: 'inline-block' }}>
    <img src={url} alt={label} style={{ width: 86, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid #ddd' }} /></a>
}

// the supervisor's side of one visit (in the test the owner presses it for them)
function Visit({ r, reload, setMsg }) {
  const [cam, setCam] = useState(null)      // 'arrive' | 'close' | {ix}
  const [busy, setBusy] = useState(false)
  const [notes, setNotes] = useState({})
  const [bad, setBad] = useState({})
  const [closeNote, setCloseNote] = useState('')
  const answered = Object.keys(r.answers || {}).length
  const all = answered >= r.checks.length

  const shot = async ({ blob, live, pos }) => {
    const what = cam; setCam(null); setBusy(true); setMsg(null)
    try {
      if (what === 'arrive' || what === 'close') {
        if (!pos || pos.error) throw new Error(pos?.error || 'الموقع ما وصل. شغّل الموقع للمتصفح وجرّب مرة ثانية.')
        const path = await upload(r.id, what, blob)
        const fn = what === 'arrive' ? 'sv_rounds_arrive' : 'sv_rounds_close'
        const args = { p_mode: MODE, p_round: r.id, p_lat: pos.lat, p_lng: pos.lng, p_acc: pos.accuracy, p_photo: path, p_live: live }
        if (what === 'close') args.p_note = closeNote || null
        const { data, error } = await supabase.rpc(fn, args)
        if (error) throw error
        if (data?.error) setMsg({ ok: false, t: data.error })
        else setMsg({ ok: true, t: what === 'arrive' ? `انسجل الوصول. داخل الفرع، تبعد ${data.dist} م.` : 'انقفلت الزيارة.' })
      } else {
        const path = await upload(r.id, `c${what.ix}`, blob)
        const { error } = await supabase.rpc('sv_rounds_answer', { p_mode: MODE, p_round: r.id, p_ix: what.ix, p_ok: false, p_note: notes[what.ix] || '', p_photo: path })
        if (error) throw error
      }
    } catch (e) { setMsg({ ok: false, t: say(e) }) }
    setBusy(false); reload()
  }
  const ok = async (ix) => {
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('sv_rounds_answer', { p_mode: MODE, p_round: r.id, p_ix: ix, p_ok: true, p_note: null, p_photo: null })
    if (error) setMsg({ ok: false, t: say(error) })
    setBusy(false); reload()
  }
  const problemPhoto = (ix) => {
    if (!(notes[ix] || '').trim()) { setMsg({ ok: false, t: 'اكتب وش المشكلة أول، وبعدين صوّرها.' }); return }
    setCam({ ix })
  }

  if (cam) return <Camera place={r.place} onDone={shot} onCancel={() => setCam(null)} />
  if (r.closed_at) return null
  if (!r.arrived_at) return (
    <button type="button" className="btn primary block" disabled={busy} onClick={() => setCam('arrive')}>
      {busy ? <span className="spinner" /> : <Icon name="camera" />} وصلت: صوّر وأنا داخل الفرع</button>)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {r.checks.map((c, ix) => {
        const a = r.answers?.[ix]
        return (
          <div key={ix} className="card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6, background: '#F7F9F5' }}>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <span className="grow">{c}</span>
              {a ? <span className={'pill ' + (a.ok ? 'ok' : 'red')}>{a.ok ? 'تمام' : 'مشكلة'}</span> : <>
                <button type="button" className="btn" disabled={busy} onClick={() => ok(ix)}>تمام</button>
                <button type="button" className="btn" disabled={busy} onClick={() => setBad({ ...bad, [ix]: true })}>مشكلة</button></>}
            </div>
            {a && !a.ok && <div className="sub">{a.note}</div>}
            {!a && bad[ix] && <>
              <input className="input" placeholder="وش المشكلة؟" value={notes[ix] || ''} onChange={(e) => setNotes({ ...notes, [ix]: e.target.value })} />
              <button type="button" className="btn primary" disabled={busy} onClick={() => problemPhoto(ix)}><Icon name="camera" /> صوّر المشكلة</button></>}
          </div>)
      })}
      {all ? <>
        <input className="input" placeholder="ملاحظة على الزيارة (اختياري)" value={closeNote} onChange={(e) => setCloseNote(e.target.value)} />
        <button type="button" className="btn primary block" disabled={busy} onClick={() => setCam('close')}>
          {busy ? <span className="spinner" /> : <Icon name="check" />} قفل الزيارة: صوّر وأنا داخل الفرع</button></>
        : <div className="sub">باقي {r.checks.length - answered} بند قبل ما تقدر تقفل الزيارة.</div>}
    </div>)
}

export default function SupervisorRounds() {
  const today = todayKuwait()
  const [st, setSt] = useState(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState(null)
  const [day, setDay] = useState(null)
  const [open, setOpen] = useState(null)
  const [urls, setUrls] = useState({})
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('sv_rounds_state', { p_mode: MODE, p_from: addDays(today, -1), p_to: addDays(today, 7) })
    if (error) { setErr(say(error)); return }
    setErr(''); setSt(data)
    const paths = []
    for (const r of data.rounds) {
      if (r.arrive_photo) paths.push(r.arrive_photo)
      if (r.close_photo) paths.push(r.close_photo)
      for (const a of Object.values(r.answers || {})) if (a.photo) paths.push(a.photo)
    }
    const need = paths.filter((p) => !urls[p])
    if (need.length) {
      const { data: signed } = await supabase.storage.from('sv-rounds').createSignedUrls(need, 3600)
      if (signed) setUrls((u) => ({ ...u, ...Object.fromEntries(signed.filter((s) => s.signedUrl).map((s) => [s.path, s.signedUrl])) }))
    }
  }, [today, urls])
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])

  const days = useMemo(() => {
    const s = new Set((st?.rounds || []).map((r) => r.visit_date)); s.add(today)
    return [...s].sort()
  }, [st, today])
  const shown = day || (days.includes(today) && (st?.rounds || []).some((r) => r.visit_date === today) ? today : days.find((d) => d >= today) || today)
  const now = st?.now || new Date().toISOString()
  const rounds = (st?.rounds || []).filter((r) => r.visit_date === shown)
  const alerts = (st?.alerts || []).filter((a) => a.at && (rounds.some((r) => r.id === a.round_id) || !a.round_id))
  const count = (k) => rounds.filter((r) => status(r, now, today).k === k).length

  const demo = async (late) => {
    setBusy(late ? 'late' : 'here'); setMsg(null)
    const p = await currentPosition()
    if (p.error) { setMsg({ ok: false, t: p.error }); setBusy(''); return }
    const { error } = await supabase.rpc('sv_rounds_test_here', { p_lat: p.lat, p_lng: p.lng, p_late: late })
    setBusy('')
    if (error) { setMsg({ ok: false, t: say(error) }); return }
    setDay(today); setMsg({ ok: true, t: late ? 'انضافت زيارة تجريبية موعدها قبل 30 دقيقة. اضغط «افحص التأخير» يوصلك التنبيه.' : 'انضافت زيارة تجريبية بمكانك الحين. افتحها وجرّب الوصول والبنود والقفل.' })
    load()
  }
  const checkLate = async () => {
    setBusy('check'); setMsg(null)
    const { data, error } = await supabase.rpc('sv_rounds_check_late', { p_mode: MODE })
    setBusy('')
    if (error) { setMsg({ ok: false, t: say(error) }); return }
    setMsg({ ok: true, t: data ? `${data} زيارة متأخرة، وراح لك تنبيه على جوالك.` : 'ما في زيارة متأخرة الحين.' })
    load()
  }
  const reset = async (id) => {
    const { error } = await supabase.rpc('sv_rounds_test_reset', { p_round: id })
    if (error) setMsg({ ok: false, t: say(error) }); else setMsg({ ok: true, t: 'رجعت الزيارة من البداية.' })
    load()
  }

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="page-head" style={{ marginBottom: 0 }}><div><h1>جولات المشرفين</h1><div className="sub">منار وأحمد حامد، كل زيارة بوقتها</div></div></div>
      <div className="notice">نسخة تجربة: منار وأحمد ما يشوفونها، وما يوصل أحد شي. أنت تضغط عنهم، والتنبيهات توصلك أنت بس.</div>
      {err && <div className="error">{err}</div>}

      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {days.map((d) => <button key={d} type="button" className={'btn' + (d === shown ? ' primary' : '')} onClick={() => { setDay(d); setOpen(null) }}>
          {d === today ? 'اليوم' : dayName(d)}</button>)}
      </div>

      <div className="card">
        <div style={{ fontWeight: 600, marginBottom: 6 }}>{dayName(shown)}{rounds[0] ? ` · ${[...new Set(rounds.map((r) => r.who))].join('، ')}` : ''}</div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="pill ok">تمت {count('done')}</span>
          <span className="pill blue">شغالة {count('on')}</span>
          <span className="pill red">متأخرة {count('late') + count('missed')}</span>
          <span className="pill gray">باقية {count('later') + count('now')}</span>
        </div>
      </div>

      {alerts.length > 0 && (
        <div className="card list" style={{ padding: '4px 14px' }}>
          {alerts.slice(0, 8).map((a) => <div key={a.id} className="list-item">
            <span className={'pill ' + (a.level === 'bad' ? 'red' : a.level === 'warn' ? 'amber' : 'ok')} style={{ flexShrink: 0 }}>{fmtTime(a.at)}</span>
            <span className="grow">{a.body}</span></div>)}
        </div>)}

      {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.t}</div>}

      {rounds.length === 0 && <div className="card sub">ما في زيارات بهاليوم.</div>}
      {rounds.map((r) => {
        const s = status(r, now, today)
        const isOpen = open === r.id
        const bads = Object.values(r.answers || {}).filter((a) => !a.ok).length
        return (
          <div key={r.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8, borderInlineStart: `4px solid ${s.cls === 'red' ? '#C0392B' : s.cls === 'ok' ? '#1F6B45' : s.cls === 'amber' ? '#D68910' : '#ccc'}` }}>
            <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} style={{ all: 'unset', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
              <div style={{ minWidth: 58, fontWeight: 700 }}>{fmtTime(r.due_at)}</div>
              <div className="grow" style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{r.place}</div>
                <div className="sub">{r.title} · {r.who}</div>
              </div>
              <span className={'pill ' + s.cls}>{s.t}</span>
            </button>
            {(r.arrived_at || r.closed_at) && (
              <div className="sub" style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {r.arrived_at && <span>وصل {fmtTime(r.arrived_at)} · داخل الفرع {r.arrive_dist} م (±{r.arrive_acc}){r.arrive_live ? '' : ' · صورة من ملف'}{mins(r.due_at, r.arrived_at) > LATE_MIN ? ` · متأخر ${mins(r.due_at, r.arrived_at)} د` : ''}</span>}
                {r.closed_at && <span>قفل {fmtTime(r.closed_at)} · قعد {mins(r.arrived_at, r.closed_at)} دقيقة{bads ? ` · ${bads} ملاحظة` : ' · كل شي تمام'}{r.close_live ? '' : ' · صورة من ملف'}</span>}
                {r.note && <span>ملاحظته: {r.note}</span>}
              </div>)}
            {(r.arrive_photo || r.close_photo) && <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <Thumb url={urls[r.arrive_photo]} label="الوصول" />
              {Object.values(r.answers || {}).filter((a) => a.photo).map((a) => <Thumb key={a.photo} url={urls[a.photo]} label={a.note || ''} />)}
              <Thumb url={urls[r.close_photo]} label="القفل" />
            </div>}
            {isOpen && <>
              {!r.arrived_at && <div className="sub">البنود: {r.checks.join('، ')}</div>}
              {r.visit_date === today && !r.closed_at && <div className="sub">تجربة: تضغط عن {r.who}. الوصول والقفل ينرفضون إذا الجوال برا الفرع بأكثر من {r.radius} م.</div>}
              {r.visit_date === today ? <Visit r={r} reload={load} setMsg={setMsg} /> : !r.closed_at && <div className="sub">تنفتح يوم الزيارة.</div>}
              {(r.arrived_at || r.demo) && <button type="button" className="btn" onClick={() => reset(r.id)}>{r.demo ? 'شيل الزيارة التجريبية' : 'رجّع الزيارة من البداية (تجربة)'}</button>}
            </>}
          </div>)
      })}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ fontWeight: 600 }}>جرّب وأنت مكانك</div>
        <div className="sub">الزيارات الحقيقية تنفتح بس داخل الفرع ويوم موعدها. عشان تجرب الحين، سو زيارة تجريبية بمكانك.</div>
        <button type="button" className="btn" disabled={!!busy} onClick={() => demo(false)}>{busy === 'here' ? <span className="spinner" /> : <Icon name="pin" />} زيارة تجريبية بمكاني الحين</button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => demo(true)}>{busy === 'late' ? <span className="spinner" /> : <Icon name="warn" />} زيارة تجريبية متأخرة</button>
        <button type="button" className="btn" disabled={!!busy} onClick={checkLate}>{busy === 'check' ? <span className="spinner" /> : <Icon name="bell" />} افحص التأخير الحين</button>
      </div>
    </div>
  )
}

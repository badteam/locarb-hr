import { useEffect, useState, useCallback } from 'react'
import KudosCard from '../components/KudosCard.jsx'
import AnnouncementCard from '../components/AnnouncementCard.jsx'
import { Link } from 'react-router-dom'
import { supabase, todayKuwait, errMsg } from '../lib/supabase'
import { useAccess } from '../lib/access.jsx'
import { useLang, LangPicker } from '../lib/i18n.jsx'
import Icon from '../components/Icon.jsx'
import PunchCode from '../components/PunchCode.jsx'
import { pushGateActive, pushState, enablePush, openPushGuide } from '../lib/push.js'
import SelfieSheet from '../components/SelfieSheet.jsx'
import { selfieActive, saveSelfie } from '../lib/selfie.js'
import AiBalanceCard from '../components/AiBalanceCard.jsx'
import CvCard from '../components/CvCard.jsx'
import SkillsCard from '../components/SkillsCard.jsx'
import Avatar, { squarePhoto } from '../components/Avatar.jsx'
import { MonthCard, ProfileCard, GrowCard } from '../components/HomeCards.jsx'
import OwnerToday, { OwnerGreeting } from '../components/OwnerToday.jsx'

// Owners don't punch: no punch button, punch code, month card or forgot-punch links for them.
// Their home is the owners' «لوحة اليوم».

// the phone's location is required to punch; tells apart "not allowed" from "couldn't get it"
const getPosition = () => new Promise((resolve) => {
  if (!navigator.geolocation) return resolve({ err: 'loc_unavailable' })
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
    (e) => resolve({ err: e.code === 1 ? 'loc_denied' : 'loc_unavailable' }),
    { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
  )
})

// which phone, and whether the page is open inside another app (WhatsApp, Instagram...) that never gives location
const UA = typeof navigator !== 'undefined' ? navigator.userAgent : ''
const PLATFORM = /iPhone|iPad|iPod/i.test(UA) ? 'ios' : /Android/i.test(UA) ? 'android' : 'other'
const IN_APP = /FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|TikTok|MicroMessenger/i.test(UA)
  || (PLATFORM === 'ios' && !/Safari\//.test(UA) && !navigator.standalone && !window.matchMedia?.('(display-mode: standalone)').matches)
  || (PLATFORM === 'android' && /; wv\)/.test(UA))
const locMessage = (err) => IN_APP ? (PLATFORM === 'android' ? 'loc_inapp_android' : 'loc_inapp_ios')
  : err === 'loc_denied' ? (PLATFORM === 'ios' ? 'loc_denied_ios' : PLATFORM === 'android' ? 'loc_denied_android' : 'loc_denied') : err

const isMorning = () => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kuwait' }).format(new Date())) < 12
const hhmm = (x) => (x ? x.slice(0, 5) : '')

export default function Home() {
  const { access } = useAccess()
  const { t, tr, tn, fmtDate, fmtTime, lang } = useLang()
  const [roster, setRoster] = useState(undefined) // today's published roster shift (null = no roster)
  const emp = access.employee
  const owner = !!access.is_owner
  // every owner (app_role admin) lands on the owners' today board; owner_today() checks it again in the database
  const ownerHome = owner
  const [today, setToday] = useState(null)
  const [docAlert, setDocAlert] = useState(null)
  const [missed, setMissed] = useState(0)
  const [notices, setNotices] = useState(0)
  const [ot, setOt] = useState({ a: 0, p: 0 })
  const [busy, setBusy] = useState(false)
  const [photoMsg, setPhotoMsg] = useState(null)
  const [moved, setMoved] = useState(null) // { id, name, sent }
  const uploadPhoto = async (file) => {
    if (!file) return
    setPhotoMsg({ ok: true, t: t('wait') })
    try {
      const f = await squarePhoto(file)
      const path = `${emp.id}/${crypto.randomUUID()}.jpg`
      const { error } = await supabase.storage.from('profile-pics').upload(path, f, { contentType: 'image/jpeg' })
      if (error) throw error
      const { error: e2 } = await supabase.rpc('submit_my_photo', { p_path: path })
      if (e2) throw e2
      setPhotoMsg({ ok: true, t: t('photo_sent') }); reload()
    } catch { setPhotoMsg({ ok: false, t: tr('صار خطأ، جرّب مرة ثانية') }) }
  }
  const [msg, setMsg] = useState(null)
  // check-in waits until this phone gets notifications (see PUSH_GATE in lib/push.js)
  const gateOn = !owner && (PLATFORM === 'android' || PLATFORM === 'ios') && pushGateActive()
  const [push, setPush] = useState(null)
  const [gate, setGate] = useState(null) // why check-in is held: 'need' | 'denied' | 'install'
  useEffect(() => {
    if (!gateOn) return
    const check = () => pushState().then((st) => { setPush(st); if (st === 'on' || st === 'unsupported') setGate(null) })
    check()
    const onVis = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [gateOn])
  // true = go ahead. The permission question must come straight from the tap, so the state read on load is used first.
  const pushGate = async () => {
    if (!gateOn) return true
    const st = push || await pushState()
    if (st === 'on' || st === 'unsupported') return true // a phone that can't take notifications at all is never locked out
    if (st === 'need_install') { setGate('install'); return false }
    if (st === 'denied') { setGate('denied'); return false }
    try { setPush(await enablePush()); setGate(null); return true } catch (e) {
      if (e.message === 'denied') { setPush('denied'); setGate('denied'); return false }
      if (e.message === 'dismissed') { setGate('need'); return false }
      return true // the phone allowed but could not subscribe (e.g. no Google services): don't block the punch
    }
  }

  // photo with the punch (see SELFIE in lib/selfie.js). ask() opens the camera and waits: a photo, «no photo», or null = cancelled.
  const [camera, setCamera] = useState(null) // { out, done }
  const [unsent, setUnsent] = useState(null) // a photo that did not go through: { id, kind, shot }
  // The location was read just before: a camera left open for more than two minutes can't be used to punch from somewhere else.
  const askSelfie = (out) => {
    if (owner || !selfieActive()) return Promise.resolve(false)
    const from = Date.now()
    return new Promise((done) => setCamera({ out, done: (x) => {
      setCamera(null)
      if (x && Date.now() - from > 120000) { setMsg({ ok: false, text: t('selfie_slow') }); done(null) } else done(x)
    } }))
  }
  const sendSelfie = async (id, kind, shot) => setUnsent(await saveSelfie(id, emp.id, kind, shot) || !shot.blob ? null : { id, kind, shot })

  const load = useCallback(async () => {
    const docs = () => supabase.from('employee_documents_status').select('document_type_name,days_left,status').eq('employee_id', emp.id).in('status', ['expired', 'expiring']).order('days_left').limit(1).then(({ data }) => setDocAlert(data?.[0] || null))
    if (owner) { docs(); return } // owners don't punch: nothing about attendance to load
    // a shift can cross midnight: an open check-in from the last 16 hours is still the current shift
    const since = new Date(Date.now() - 16 * 3600 * 1000).toISOString()
    const { data: open } = await supabase.from('attendance').select('*').eq('employee_id', emp.id).is('check_out_at', null).gt('check_in_at', since).order('check_in_at', { ascending: false }).limit(1)
    if (open?.[0]) setToday(open[0])
    else {
      const { data } = await supabase.from('attendance').select('*').eq('employee_id', emp.id).eq('work_date', todayKuwait()).order('check_in_at', { ascending: false }).limit(1)
      setToday(data?.[0] || null)
    }
    await docs()
    supabase.from('missed_punches').select('id', { count: 'exact', head: true }).eq('employee_id', emp.id).eq('resolved', false).then(({ count }) => setMissed(count || 0))
    supabase.from('overtime_entries').select('status,minutes,approved_minutes').eq('employee_id', emp.id).gte('work_date', todayKuwait().slice(0, 7) + '-01').in('status', ['approved', 'pending'])
      .then(({ data }) => setOt({ a: (data || []).filter((x) => x.status === 'approved').reduce((s, x) => s + (x.approved_minutes || 0), 0), p: (data || []).filter((x) => x.status === 'pending').reduce((s, x) => s + x.minutes, 0) }))
    supabase.rpc('my_roster_now').then(({ data }) => setRoster(data || null))
    supabase.from('disciplinary_notices').select('id', { count: 'exact', head: true }).eq('employee_id', emp.id).eq('status', 'pending').then(({ count }) => setNotices(count || 0))
  }, [emp.id, owner])
  const { reload } = useAccess()
  useEffect(() => { load(); reload() }, [load, reload])

  const open = today && !today.check_out_at
  const done = today && today.check_out_at

  // blocked for lack of location: explain how to fix it on this phone, and let HR see who is stuck
  const locFailed = (err, action) => {
    setMsg({ ok: false, text: t(locMessage(err)) }); setBusy(false)
    supabase.rpc('log_punch_failure', { p_action: action, p_reason: IN_APP ? 'inapp' : err === 'loc_denied' ? 'denied' : 'unavailable', p_platform: PLATFORM, p_in_app: IN_APP })
  }
  const [copied, setCopied] = useState(false)
  const copyLink = async () => { try { await navigator.clipboard.writeText(window.location.href); setCopied(true) } catch { setCopied(false) } }

  const act = async () => {
    setBusy(true); setMsg(null); setUnsent(null)
    try {
      if (open) {
        const pos = await getPosition()
        if (pos.err) { locFailed(pos.err, 'out'); return }
        const shot = await askSelfie(true)
        if (shot === null) { setBusy(false); return }
        const { data, error } = await supabase.rpc('check_out', { p_lat: pos.lat, p_lng: pos.lng })
        if (error) throw error
        if (shot) await sendSelfie(data.id, 'out', shot)
        setMsg({ ok: true, text: t('checked_out_ok') })
      } else {
        if (!(await pushGate())) { setBusy(false); return }
        const pos = await getPosition()
        if (pos.err) { locFailed(pos.err, 'in'); return }
        const shot = await askSelfie(false)
        if (shot === null) { setBusy(false); return }
        const { data, error } = await supabase.rpc('check_in', { p_lat: pos.lat, p_lng: pos.lng, p_method: 'app' })
        if (error) throw error
        if (shot) await sendSelfie(data.id, 'in', shot)
        let text = t('checked_in_ok')
        if (data?.late_minutes > 0) text += ' · ' + t('late_by', { n: data.late_minutes })
        if (data?.inside_geofence === false) text += ' · ' + t('outside_branch')
        setMsg({ ok: true, text })
        // punched inside another branch: ask if they moved there
        if (data?.branch_id && data.branch_id !== (roster?.kind === 'work' ? roster.branch_id : emp.branch_id) && roster?.kind !== 'work') {
          const { data: b } = await supabase.from('branches').select('id,name').eq('id', data.branch_id).single()
          if (b) setMoved({ id: b.id, name: b.name })
        }
      }
      await load()
    } catch (e) {
      const m = e.message || ''
      setMsg({ ok: false, text: m.includes('already checked in') ? t('already_in') : m.includes('location required') ? t('loc_unavailable')
        : m.includes('just checked out') ? tr('توك مسجل انصراف. انتظر ٥ دقايق وبعدين سجل حضور')
        : m.includes('just checked in') ? tr('توك مسجل حضور. انتظر دقيقتين قبل الانصراف') : tr(errMsg(e)) })
    }
    setBusy(false)
  }

  const hours = today?.check_in_at ? (((today.check_out_at ? new Date(today.check_out_at) : new Date()) - new Date(today.check_in_at)) / 3600000) : 0

  return (
    <div style={{ maxWidth: 520, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="row">
        <label style={{ position: 'relative', cursor: 'pointer' }} title={t('my_photo')}>
          <Avatar name={emp.full_name} path={emp.personal_pic_path} size={56} style={{ background: 'var(--green)', color: '#fff' }} />
          <span style={{ position: 'absolute', bottom: -2, insetInlineEnd: -2, background: '#fff', borderRadius: 10, width: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 1px 3px rgba(0,0,0,.2)' }}><Icon name="camera" size={13} /></span>
          <input type="file" accept="image/*" hidden onChange={(e) => { uploadPhoto(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {ownerHome ? <div className="grow"><OwnerGreeting name={emp.full_name} /></div> : <div className="grow">
          <h1 style={{ fontSize: 20 }}>{isMorning() ? t('good_morning') : t('good_evening')}, {emp.full_name.split(' ')[0]}</h1>
          <div className="sub">{[tn(emp.job_title), access.branch_name && `${t('branch')}: ${tn(access.branch_name)}`].filter(Boolean).join(' · ')}</div>
          {(emp.civil_id || emp.nationality) && <div className="sub">{[emp.civil_id && <span key="c">{tr('الرقم المدني')}: <span className="ltr num">{emp.civil_id}</span></span>, emp.nationality && <span key="n">{tr('الجنسية')}: {tn(emp.nationality)}</span>].filter(Boolean).reduce((a, x, i) => (i ? [...a, ' · ', x] : [x]), [])}</div>}
        </div>}
      </div>
      {access.is_owner && <AiBalanceCard />}
      {photoMsg && <div className={photoMsg.ok ? 'notice' : 'error'}>{photoMsg.t}</div>}
      {!photoMsg && emp.pending_pic_path && <div className="notice">{t('photo_pending')}</div>}
      {!photoMsg && !emp.pending_pic_path && emp.pic_note && <div className="warn">{t('photo_rejected_note', { note: emp.pic_note })}</div>}
      <AnnouncementCard />
      <LangPicker />
      {ownerHome && <OwnerToday />}

      {!owner && roster !== undefined && (
        <Link to="/my-schedule" className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6, textDecoration: 'none', color: 'inherit', borderInlineStart: '5px solid var(--green)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="sub">{fmtDate(new Date())}</span>
            <span className="sub" style={{ fontWeight: 600 }}>{t('nav_schedule')} ›</span>
          </div>
          {roster?.kind === 'work' ? <>
            <div style={{ fontSize: 20, fontWeight: 700 }}><Icon name="pin" size={18} /> {t('now_at', { b: lang === 'ar' ? roster.branch_name : (roster.branch_name_en || tn(roster.branch_name)) })}</div>
            <div style={{ fontSize: 17 }}>{t('now_hours', { s: hhmm(roster.start_time), e: hhmm(roster.end_time) })}</div>
          </> : roster ? <div style={{ fontSize: 20, fontWeight: 700 }}>{roster.kind === 'off' ? t('now_off') : t(roster.kind === 'sick' ? 'sched_sick' : 'sched_leave')}</div>
          : <>
            {access.branch_name && <div style={{ fontSize: 20, fontWeight: 700 }}><Icon name="pin" size={18} /> {t('now_at', { b: tn(access.branch_name) })}</div>}
            {emp.work_mode === 'shift' && access.shift
              ? <div style={{ fontSize: 17 }}>{t('now_hours', { s: hhmm(access.shift.start_time), e: hhmm(access.shift.end_time) })}</div>
              : emp.work_mode === 'official' && emp.official_start
                ? <div style={{ fontSize: 17 }}>{t('now_hours', { s: hhmm(emp.official_start), e: hhmm(emp.official_end) })}</div>
                : <div className="sub">{t('flexible_hours', { n: Number(access.daily_hours || 8) })}</div>}
          </>}
          {roster?.kind !== 'off' && roster?.kind !== 'leave' && roster?.kind !== 'sick' && (
            <div className="sub" style={{ fontWeight: 600, color: today?.check_in_at ? 'var(--green)' : '#B7791F' }}>
              {today?.check_in_at ? t('st_in', { t: fmtTime(today.check_in_at) }) + ' · ' + (today.late_minutes > 0 ? t('late_by', { n: today.late_minutes }) : t('st_ontime')) : t('st_not_in')}
            </div>)}
          {roster?.note && <div className="sub">{roster.note}</div>}
        </Link>)}

      {!owner && <SkillsCard />}
      {!owner && IN_APP && !['device', 'kiosk'].includes(emp.punch_mode) && !done && (
        <div className="warn" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <span>{t(locMessage('loc_denied'))}</span>
          <button type="button" className="btn" onClick={copyLink}>{t('copy_link')}</button>
          {copied && <span>{t('link_copied')}</span>}
        </div>
      )}
      {!owner && <>
      <div style={{ padding: '18px 0', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
        {['device', 'kiosk'].includes(emp.punch_mode) ? (
          <div className="notice" style={{ textAlign: 'center', display: 'flex', alignItems: 'center', gap: 10 }}><Icon name="finger" /> {t(emp.punch_mode === 'device' ? 'punch_device_only' : 'punch_kiosk_only')}</div>
        ) : done ? (
          <div className="notice" style={{ textAlign: 'center' }}>{t('day_done')}</div>
        ) : (
          <button className={'checkin' + (open ? ' out' : '')} onClick={act} disabled={busy}>
            <Icon name="finger" size={54} stroke={1.5} />
            {busy ? t('wait') : open ? t('check_out') : t('check_in')}
          </button>
        )}
        {gate && !open && (
          <div className="warn" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8, width: '100%' }}>
            <span>{t(gate === 'install' ? 'pg_install_ios' : gate === 'denied' ? (PLATFORM === 'ios' ? 'pg_denied_ios' : 'pg_denied_android') : 'pg_need')}</span>
            {gate === 'install' && <button type="button" className="btn" onClick={openPushGuide}>{t('pg_how')}</button>}
          </div>
        )}
        {msg && <div className={msg.ok ? 'notice' : 'error'}>{msg.text}</div>}
        {unsent && <div className="warn"><span className="grow">{t('selfie_not_sent')}</span>
          <button type="button" className="btn" disabled={busy} onClick={async () => { setBusy(true); await sendSelfie(unsent.id, unsent.kind, unsent.shot); setBusy(false) }}>{t('selfie_resend')}</button></div>}
        {camera && <SelfieSheet out={camera.out} onDone={camera.done} onCancel={() => camera.done(null)} />}
        {moved && !moved.sent && (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'center', width: '100%' }}>
            <strong style={{ fontSize: 17 }}>{t('ask_moved', { b: tn(moved.name) })}</strong>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn primary" style={{ minWidth: 100 }} onClick={async () => { await supabase.rpc('request_branch_change', { p_branch: moved.id }); setMoved({ ...moved, sent: true }) }}>{t('yes')}</button>
              <button className="btn" style={{ minWidth: 100 }} onClick={() => setMoved(null)}>{t('no')}</button>
            </div>
          </div>)}
        {moved?.sent && <div className="notice">{t('sent_hr_ok')}</div>}
      </div>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))' }}>
        <div className="card stat" style={{ textAlign: 'center', padding: 12 }}><div className="label">{t('in_time')}</div><div style={{ fontSize: 17, fontWeight: 600 }}>{fmtTime(today?.check_in_at)}</div></div>
        <div className="card stat" style={{ textAlign: 'center', padding: 12 }}><div className="label">{t('out_time')}</div><div style={{ fontSize: 17, fontWeight: 600 }}>{fmtTime(today?.check_out_at)}</div></div>
        <div className="card stat" style={{ textAlign: 'center', padding: 12 }}><div className="label">{t('hours')}</div><div style={{ fontSize: 17, fontWeight: 600 }} className="ltr">{Math.floor(hours)}:{String(Math.round((hours % 1) * 60)).padStart(2, '0')}</div></div>
      </div>
      </>}

      <KudosCard />

      {!owner && (ot.a > 0 || ot.p > 0) && (
        <div className="card row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <strong>{t('ot_month')}</strong>
          <span className="sub">{t('ot_approved', { n: (ot.a / 60).toFixed(1) })}{ot.p > 0 ? ' · ' + t('ot_pending', { n: (ot.p / 60).toFixed(1) }) : ''}</span>
        </div>
      )}
      {!owner && missed > 0 && <Link to="/corrections" className="warn"><Icon name="finger" /><span className="grow">{t('missed_count', { n: missed })}</span><strong>{t('send_request')}</strong></Link>}
      {!owner && notices > 0 && <Link to="/notices" className="warn" style={{ background: 'var(--red-bg)', color: 'var(--red)' }}><Icon name="warn" /><span className="grow">{t('notice_needs_sign')}</span><strong>{t('read')}</strong></Link>}
      {!owner && emp.punch_mode !== 'mobile' && <PunchCode />}
      {!owner && <MonthCard employeeId={emp.id} missed={missed} />}
      <ProfileCard emp={emp} onPhoto={uploadPhoto} />
      {!owner && <div id="cv-card"><CvCard employeeId={emp.id} /></div>}
      {!owner && <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Link to="/leaves" className="btn">{t('request_leave_balance', { n: emp.leave_balance })}</Link>
        <Link to="/corrections" className="btn">{t('forgot_punch')}</Link>
      </div>}
      {docAlert && (
        <Link to="/my-documents" className="warn" style={docAlert.status === 'expired' ? { background: 'var(--red-bg)', color: 'var(--red)' } : null}>
          <Icon name="warn" />
          <span className="grow">{docAlert.status === 'expired' ? t('doc_is_expired', { doc: tn(docAlert.document_type_name) }) : t('doc_expires_in', { doc: tn(docAlert.document_type_name), n: docAlert.days_left })}</span>
          <strong>{t('renew')}</strong>
        </Link>
      )}
      {!owner && <GrowCard />}
    </div>
  )
}

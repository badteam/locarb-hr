import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, todayKuwait } from '../lib/supabase'
import { useLang } from '../lib/i18n.jsx'
import { pushState, enablePush } from '../lib/push.js'
import Icon from './Icon.jsx'

// Cards on the employee home page: what they did this month (so they know every punch is seen), how complete their
// file is (photo, CV, papers, details), and a closing line that their commitment counts.

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)

export function MonthCard({ employeeId, missed }) {
  const { t } = useLang()
  const [s, setS] = useState(null)
  useEffect(() => {
    const from = todayKuwait().slice(0, 7) + '-01'
    supabase.from('attendance').select('work_date,late_minutes,inside_geofence').eq('employee_id', employeeId).gte('work_date', from)
      .then(({ data }) => {
        const rows = data || []
        const days = new Set(rows.map((r) => r.work_date))
        const lateDays = new Set(rows.filter((r) => (r.late_minutes || 0) > 0).map((r) => r.work_date))
        setS({
          days: days.size,
          ontime: pct(days.size - lateDays.size, days.size),
          late: rows.reduce((a, r) => a + (r.late_minutes || 0), 0),
          outside: rows.filter((r) => r.inside_geofence === false).length,
        })
      })
  }, [employeeId])
  if (!s || !s.days) return null
  const good = s.ontime >= 90 && !s.outside && !missed
  const box = (label, val, bad) => (
    <div className="card stat" style={{ textAlign: 'center', padding: 10 }}>
      <div className="label" style={{ fontSize: 12 }}>{label}</div>
      <div style={{ fontSize: 19, fontWeight: 700, color: bad ? 'var(--red)' : undefined }} className="num">{val}</div>
    </div>)
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div><strong>{t('month_title')}</strong><div className="sub">{t('month_sub')}</div></div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8 }}>
        {box(t('m_days'), s.days)}
        {box(t('m_ontime'), s.ontime + '%', s.ontime < 80)}
        {box(t('m_late'), s.late, s.late > 30)}
        {box(t('m_outside'), s.outside, s.outside > 0)}
        {box(t('m_missed'), missed, missed > 0)}
      </div>
      <div className={good ? 'notice' : 'warn'}>{good ? t('m_great') : t('m_improve')}</div>
    </div>)
}

export function ProfileCard({ emp, onPhoto }) {
  const { t } = useLang()
  const [cv, setCv] = useState(undefined)
  const [docs, setDocs] = useState(undefined)
  const [push, setPush] = useState(undefined)
  useEffect(() => {
    supabase.rpc('my_cv_status').then(({ data }) => setCv(data || null))
    supabase.from('employee_documents_status').select('id', { count: 'exact', head: true }).eq('employee_id', emp.id).then(({ count }) => setDocs(count || 0))
    pushState().then(setPush).catch(() => setPush('unsupported'))
  }, [emp.id])
  if (cv === undefined || docs === undefined || push === undefined) return null

  const info = [['civil_id', 'pi_civil'], ['nationality', 'pi_nat'], ['birth_date', 'pi_birth'], ['passport_no', 'pi_passport']]
  const infoMissing = info.filter(([f]) => !emp[f])
  const hasPhoto = !!(emp.personal_pic_path || emp.pending_pic_path)
  const cvNeeded = !!(cv?.needed || cv?.cv)
  const items = [
    { k: 'photo', ok: hasPhoto, label: t('pi_photo'), action: <label className="btn" style={{ cursor: 'pointer' }}>{t('pi_add')}<input type="file" accept="image/*" hidden onChange={(e) => { onPhoto(e.target.files?.[0]); e.target.value = '' }} /></label> },
    cvNeeded && { k: 'cv', ok: !!cv?.cv, label: t('pi_cv'), action: <a href="#cv" className="btn" onClick={(e) => { e.preventDefault(); document.getElementById('cv-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }}>{t('pi_add')}</a> },
    { k: 'docs', ok: docs > 0, label: t('pi_docs'), action: <Link to="/my-documents" className="btn">{t('pi_add')}</Link> },
    push !== 'unsupported' && { k: 'push', ok: push === 'on', label: t('pi_notif'), action: push === 'off' ? <button className="btn" onClick={async () => { try { await enablePush() } catch { /* the bottom bar explains */ } setPush(await pushState()) }}>{t('pi_on')}</button> : null },
  ].filter(Boolean)
  const total = items.length + info.length
  const done = items.filter((i) => i.ok).length + (info.length - infoMissing.length)
  const p = pct(done, total)

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{t('prof_title', { n: p })}</strong>
      </div>
      <div style={{ height: 8, background: 'var(--line, #E5E7EB)', borderRadius: 6, overflow: 'hidden' }}>
        <div style={{ width: p + '%', height: '100%', background: p >= 100 ? 'var(--green)' : p >= 60 ? '#D69E2E' : 'var(--red)', transition: 'width .4s' }} />
      </div>
      {p >= 100 ? <div className="notice">{t('prof_done')}</div> : <>
        <div className="sub">{t('prof_sub')}</div>
        {items.filter((i) => !i.ok).map((i) => (
          <div key={i.k} className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
            <span><Icon name="warn" size={15} /> {i.label}</span>{i.action}
          </div>))}
        {infoMissing.length > 0 && (
          <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
            <span><Icon name="warn" size={15} /> {t('pi_info', { x: infoMissing.map(([, k]) => t(k)).join('، ') })}</span>
            <span className="sub">{t('pi_info_hr')}</span>
          </div>)}
      </>}
    </div>)
}

export function GrowCard() {
  const { t } = useLang()
  return (
    <div className="card" style={{ background: 'linear-gradient(135deg, #1F6B45, #2F855A)', color: '#fff', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong style={{ fontSize: 17 }}>{t('grow_title')}</strong>
      <div style={{ lineHeight: 1.8, opacity: 0.95 }}>{t('grow_body')}</div>
    </div>)
}

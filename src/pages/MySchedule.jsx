import { useEffect, useState } from 'react'
import { supabase, todayKuwait } from '../lib/supabase'
import { useAccess } from '../lib/access.jsx'
import { useLang, LANGS } from '../lib/i18n.jsx'

const hhmm = (x) => (x ? x.slice(0, 5) : '')
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

// the employee's own published roster: from today on, or the whole month
export default function MySchedule() {
  const { access } = useAccess()
  const { t, tn, lang } = useLang()
  const [rows, setRows] = useState(null)
  const [all, setAll] = useState(false)
  const [branches, setBranches] = useState({})
  const today = todayKuwait()
  const locale = LANGS.find((l) => l.code === lang)?.locale || 'ar-KW'

  useEffect(() => {
    const from = all ? today.slice(0, 7) + '-01' : today
    supabase.from('roster_days').select('*').eq('employee_id', access.employee.id).gte('day', from).lte('day', addDays(today, 40)).order('day')
      .then(({ data }) => setRows(data || []))
    supabase.from('branches').select('id,name,name_en').then(({ data }) => setBranches(Object.fromEntries((data || []).map((b) => [b.id, b]))))
  }, [access.employee.id, all, today])

  const bname = (id) => { const b = branches[id]; return b ? (lang === 'ar' ? b.name : b.name_en || tn(b.name)) : '' }
  const dayLabel = (iso) => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC', numberingSystem: 'latn' }).format(new Date(iso + 'T12:00:00Z'))

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="page-head"><h1>{t('sched_title')}</h1>
        <button className="btn" onClick={() => setAll(!all)}>{all ? t('sched_today_tag') : t('sched_all')}</button></div>
      {rows && rows.length === 0 && <div className="card empty">{t('sched_none')}</div>}
      <div className="card list" style={{ padding: '4px 14px' }}>
        {(rows || []).map((r) => {
          const isToday = r.day === today
          const past = r.day < today
          return (
            <div key={r.day} className="list-item" style={{ opacity: past ? 0.55 : 1, background: isToday ? 'var(--green-soft)' : undefined, borderRadius: isToday ? 10 : undefined, paddingInline: isToday ? 8 : undefined }}>
              <span className="grow">
                <div style={{ fontWeight: 600 }}>{dayLabel(r.day)}{isToday ? ' · ' + t('sched_today_tag') : r.day === addDays(today, 1) ? ' · ' + t('sched_tomorrow') : ''}</div>
                {r.kind === 'work' && <div className="sub">{bname(r.branch_id)}</div>}
                {r.note && <div className="sub">{r.note}</div>}
              </span>
              {r.kind === 'work'
                ? <strong className="ltr" style={{ fontSize: 17 }}>{hhmm(r.start_time)} – {hhmm(r.end_time)}</strong>
                : <span className="pill" style={{ background: r.kind === 'off' ? '#EEF1EC' : r.kind === 'sick' ? 'var(--red-bg)' : 'var(--amber-bg)', color: r.kind === 'off' ? 'var(--muted)' : r.kind === 'sick' ? 'var(--red)' : 'var(--amber)' }}>
                    {t(r.kind === 'off' ? 'sched_off' : r.kind === 'sick' ? 'sched_sick' : 'sched_leave')}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

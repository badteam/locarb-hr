import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLang } from '../lib/i18n.jsx'

// A message from management pops up as soon as the app opens, until the employee taps OK.
// Shows unread notifications of kind 'message', or any notification with params.popup = true.
export default function PopupNotice({ employeeId }) {
  const { t, lang, dir } = useLang()
  const navigate = useNavigate()
  const [n, setN] = useState(null)
  const [pic, setPic] = useState('')
  const [answers, setAnswers] = useState({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!employeeId) return
    let alive = true
    const load = () => supabase.from('notifications').select('id,title,body,link,kind,params,created_at')
      .eq('employee_id', employeeId).is('read_at', null).or('kind.eq.message,params->>popup.eq.true')
      .order('created_at', { ascending: true }).limit(1)
      .then(({ data }) => { if (alive) setN(data?.[0] || null) })
    load()
    const onVis = () => document.visibilityState === 'visible' && load()
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('notifications-changed', load)
    return () => { alive = false; document.removeEventListener('visibilitychange', onVis); window.removeEventListener('notifications-changed', load) }
  }, [employeeId])
  useEffect(() => {
    setPic('')
    setAnswers({})
    setError('')
    setSaving(false)
    const path = n?.params?.image_path
    if (!path) return
    supabase.storage.from('profile-pics').createSignedUrl(path, 3600).then(({ data }) => setPic(data?.signedUrl || ''))
  }, [n?.id])
  useEffect(() => {
    if (n?.params?.form_type !== 'bread_weights' || n.params.shown_at || document.visibilityState !== 'visible') return
    const shown_at = new Date().toISOString()
    supabase.from('notifications').update({ params: { ...n.params, shown_at } })
      .eq('id', n.id).eq('employee_id', employeeId).is('read_at', null)
      .then(({ error }) => {
        if (!error) setN(current => current?.id === n.id ? { ...current, params: { ...current.params, shown_at } } : current)
      })
  }, [n, employeeId])
  if (!n) return null
  const isMsg = n.kind === 'message'
  const title = n.params?.title_tr?.[lang] || (isMsg ? (n.params?.title || (t('nk_message') + (n.params?.from ? ' · ' + n.params.from : ''))) : n.title)
  const body = n.params?.tr?.[lang] || (isMsg ? (n.params?.text || n.body) : n.body)
  const isWeights = n.params?.form_type === 'bread_weights' && Array.isArray(n.params?.fields)
  const fields = isWeights ? n.params.fields : []
  const submitWeights = async (event) => {
    event.preventDefault()
    if (saving) return
    const response = {}
    for (const field of fields) {
      const value = answers[field.id]
      if (value === null) { response[field.id] = null; continue }
      if (value === undefined || value === '' || !Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 2000) {
        setError('اكتب وزنًا صحيحًا لكل صنف أو اختر غير متوفر.')
        return
      }
      response[field.id] = Number(value)
    }
    setSaving(true)
    setError('')
    const now = new Date().toISOString()
    const { data, error: saveError } = await supabase.from('notifications')
      .update({ params: { ...n.params, shown_at: n.params.shown_at || now, response, submitted_at: now }, read_at: now })
      .eq('id', n.id).eq('employee_id', employeeId).select('id').maybeSingle()
    setSaving(false)
    if (saveError || !data) { setError('لم يتم حفظ الرد. حاول مرة أخرى.'); return }
    setN(null)
    window.dispatchEvent(new Event('notifications-changed'))
  }
  const close = async (go) => {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)
    setN(null)
    window.dispatchEvent(new Event('notifications-changed'))
    if (go && n.link) /^https?:/.test(n.link) ? window.location.assign(n.link) : navigate(n.link)   // portal pages have a full address
  }
  return (
    <div className="overlay" style={{ zIndex: 1000 }}>
      <div className="sheet" dir={dir} style={{ maxWidth: 440, ...(isWeights ? { maxHeight: "85dvh", overflowY: "auto" } : {}) }}>
        {n.params?.stars ? <div className="pn-stars" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i} style={{ '--a': (i * 360 / 14) + 'deg', '--d': (i % 3) * 0.08 + 's' }}>★</span>)}</div> : null}
        {pic ? <img src={pic} alt="" className="pn-pic" /> : <div style={{ fontSize: 34, textAlign: 'center' }}>{n.params?.stars ? '🏆' : '📣'}</div>}
        <h2 style={{ fontSize: 20, textAlign: 'center', margin: '6px 0 12px' }}>{title}</h2>
        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, fontSize: 16 }}>{body}</div>
        {isWeights ? <form dir="rtl" onSubmit={submitWeights} style={{ marginTop: 14 }}>
          {n.params.preview ? <p style={{ fontWeight: 600, color: '#b96a10' }}>نسخة تجريبية للمالك — لا تدخل في الدراسة</p> : null}
          {fields.map(field => <div key={field.id} style={{ borderBottom: '1px solid #ddd', padding: '10px 0' }}>
            <label htmlFor={'weight-' + field.id} style={{ display: 'block', fontWeight: 600, marginBottom: 5 }}>{field.label}</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input id={'weight-' + field.id} type="number" inputMode="decimal" min="0.1" max="2000" step="0.1"
                disabled={saving || answers[field.id] === null} value={answers[field.id] ?? ''}
                onChange={e => setAnswers(a => ({ ...a, [field.id]: e.target.value }))}
                placeholder="الوزن" style={{ width: '48%', minWidth: 80, padding: 10, borderRadius: 8, border: '1px solid #aaa', fontSize: 16 }} />
              <span>جم</span>
              <label style={{ display: 'flex', gap: 4, alignItems: 'center', whiteSpace: 'nowrap', fontSize: 13 }}>
                <input type="checkbox" disabled={saving} checked={answers[field.id] === null} onChange={e => setAnswers(a => ({ ...a, [field.id]: e.target.checked ? null : '' }))} /> غير متوفر
              </label>
            </div>
          </div>)}
          {error ? <p role="alert" style={{ color: '#b42318', fontSize: 14 }}>{error}</p> : null}
          <button type="submit" className="btn primary block" disabled={saving} style={{ marginTop: 14 }}>{saving ? 'جاري الحفظ...' : 'إرسال الأوزان'}</button>
          <button type="button" className="btn block" disabled={saving} onClick={() => setN(null)} style={{ marginTop: 8 }}>لاحقاً</button>
        </form> : <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          {n.link ? <button className="btn primary block" onClick={() => close(true)}>{lang === 'ar' ? 'افتح' : 'Open'}</button> : null}
          <button className={'btn block' + (n.link ? '' : ' primary')} onClick={() => close(false)}>{lang === 'ar' ? 'تمام' : 'OK'}</button>
        </div>}
      </div>
    </div>
  )
}

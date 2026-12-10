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
    const path = n?.params?.image_path
    if (!path) return
    supabase.storage.from('profile-pics').createSignedUrl(path, 3600).then(({ data }) => setPic(data?.signedUrl || ''))
  }, [n?.id])
  if (!n) return null
  const isMsg = n.kind === 'message'
  const title = n.params?.title_tr?.[lang] || (isMsg ? (n.params?.title || (t('nk_message') + (n.params?.from ? ' · ' + n.params.from : ''))) : n.title)
  const body = n.params?.tr?.[lang] || (isMsg ? (n.params?.text || n.body) : n.body)
  const close = async (go) => {
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)
    setN(null)
    window.dispatchEvent(new Event('notifications-changed'))
    if (go && n.link) navigate(n.link)
  }
  return (
    <div className="overlay" style={{ zIndex: 1000 }}>
      <div className="sheet" dir={dir} style={{ maxWidth: 440 }}>
        {n.params?.stars ? <div className="pn-stars" aria-hidden="true">{Array.from({ length: 14 }, (_, i) => <span key={i} style={{ '--a': (i * 360 / 14) + 'deg', '--d': (i % 3) * 0.08 + 's' }}>★</span>)}</div> : null}
        {pic ? <img src={pic} alt="" className="pn-pic" /> : <div style={{ fontSize: 34, textAlign: 'center' }}>{n.params?.stars ? '🏆' : '📣'}</div>}
        <h2 style={{ fontSize: 20, textAlign: 'center', margin: '6px 0 12px' }}>{title}</h2>
        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, fontSize: 16 }}>{body}</div>
        <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          {n.link ? <button className="btn primary block" onClick={() => close(true)}>{lang === 'ar' ? 'افتح' : 'Open'}</button> : null}
          <button className={'btn block' + (n.link ? '' : ' primary')} onClick={() => close(false)}>{lang === 'ar' ? 'تمام' : 'OK'}</button>
        </div>
      </div>
    </div>
  )
}

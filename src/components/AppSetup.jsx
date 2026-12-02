import { useEffect, useState } from 'react'
import { useLang } from '../lib/i18n.jsx'
import Icon from './Icon.jsx'
import { PUSH_READY, PLATFORM, isStandalone, pushState, enablePush, canPromptInstall, onInstallable, promptInstall } from '../lib/push.js'

// Home-page card: save the site as an app on the phone and turn on notifications (punch reminders, roster changes, messages).
// Disappears once notifications are on. "Later" hides it for 3 days on this phone.
export default function AppSetup() {
  const { t } = useLang()
  const [state, setState] = useState(null)
  const [installable, setInstallable] = useState(canPromptInstall())
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [hidden, setHidden] = useState(() => { try { return Number(localStorage.getItem('appsetup_later') || 0) > Date.now() } catch { return false } })

  useEffect(() => { pushState().then(setState); return onInstallable(setInstallable) }, [])

  if (!PUSH_READY) return null
  if (!state || state === 'on' || state === 'unsupported' || hidden) return null

  const turnOn = async () => {
    setBusy(true); setErr('')
    try { setState(await enablePush()) } catch (e) { if (e.message === 'denied') setState('denied'); else if (e.message !== 'dismissed') setErr(t('notifs_err')) }
    setBusy(false)
  }
  const later = () => { try { localStorage.setItem('appsetup_later', String(Date.now() + 3 * 864e5)) } catch { /* ignore */ } setHidden(true) }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--green)', background: 'var(--green-soft)' }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <Icon name="bell" />
        <div className="grow">
          <strong>{t('app_setup_title')}</strong>
          <div className="sub">{t('app_setup_sub')}</div>
        </div>
      </div>
      {state === 'need_install' && <div className="notice">{t('ios_install_steps')}</div>}
      {state === 'denied' && <div className="warn">{t('notifs_denied')}</div>}
      {state === 'off' && (
        <button className="btn primary block" onClick={turnOn} disabled={busy}><Icon name="bell" /> {busy ? t('wait') : t('enable_notifs')}</button>
      )}
      {!isStandalone() && installable && (
        <button className="btn block" onClick={() => promptInstall()}><Icon name="download" /> {t('install_app')}</button>
      )}
      {!isStandalone() && !installable && PLATFORM === 'android' && state === 'off' && <div className="sub">{t('android_install_steps')}</div>}
      {err && <div className="error">{err}</div>}
      <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={later}>{t('later')}</button>
    </div>
  )
}

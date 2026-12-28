import { useEffect, useRef, useState } from 'react'
import { useLang } from '../lib/i18n.jsx'
import { shrinkFrame, shrinkFile } from '../lib/selfie.js'
import Icon from './Icon.jsx'

const IOS = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent)

// Front camera, one button. onDone({ blob, how }) with a photo, or onDone({ how: 'none', reason }) when the camera can't be used:
// the punch then goes on and is marked «no photo». onCancel = nothing is punched.
export default function SelfieSheet({ out, onDone, onCancel }) {
  const { t } = useLang()
  const video = useRef(null), stream = useRef(null), ended = useRef(false), failed = useRef(null)
  const [ready, setReady] = useState(false)
  const [fail, setFailState] = useState(null) // denied | no_camera | failed
  const setFail = (v) => { failed.current = v; setFailState(v) }
  const [busy, setBusy] = useState(false)
  const [bad, setBad] = useState(false)

  const stop = () => { stream.current?.getTracks().forEach((x) => x.stop()); stream.current = null }
  const start = async () => {
    setFail(null); setReady(false)
    if (!navigator.mediaDevices?.getUserMedia) return setFail('no_camera')
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 640 } }, audio: false })
      if (ended.current) return s.getTracks().forEach((x) => x.stop()) // closed while the phone was asking
      stop(); stream.current = s; setFail(null)
      video.current.srcObject = s
      await video.current.play()
    } catch (e) {
      if (!ended.current) setFail(e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied' : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'no_camera' : 'failed')
    }
  }
  useEffect(() => {
    ended.current = false
    start()
    // some old phones never answer: offer the other ways instead of a black box
    const slow = setTimeout(() => { if (!video.current?.videoWidth) setFail(failed.current || 'failed') }, 12000)
    const hide = () => { if (document.visibilityState === 'hidden') stop(); else if (!stream.current && !failed.current) start() } // back from the phone's camera app: leave the screen as it is
    document.addEventListener('visibilitychange', hide)
    return () => { ended.current = true; clearTimeout(slow); document.removeEventListener('visibilitychange', hide); stop() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const shoot = async () => {
    setBusy(true)
    const blob = await shrinkFrame(video.current)
    if (!blob) { setBusy(false); setFail('failed'); return }
    stop(); onDone({ blob, how: 'live' })
  }
  const fromPhone = async (file) => {
    if (!file) return
    setBusy(true); setBad(false)
    const blob = await shrinkFile(file)
    setBusy(false)
    if (blob) { stop(); onDone({ blob, how: 'file' }) } else setBad(true)
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={t('selfie_title')}>
      <div className="sheet selfie">
        <div className="sheet-head" style={{ marginBottom: 10 }}><h2 style={{ fontSize: 20 }}>{t('selfie_title')}</h2>
          <button type="button" className="icon-btn" aria-label={t('cancel')} onClick={onCancel}><Icon name="x" /></button></div>
        {/* both parts stay on the page: the video is needed to start again, and the file box to receive the picture */}
        <div style={{ display: fail ? 'none' : 'block' }}>
          <div className="selfie-frame"><video ref={video} playsInline muted autoPlay onPlaying={() => setReady(true)} />{!ready && <span className="spinner" />}</div>
          <button type="button" className="btn primary block selfie-go" disabled={!ready || busy} onClick={shoot}><Icon name="camera" /> {t(out ? 'selfie_go_out' : 'selfie_go_in')}</button>
        </div>
        <div className="form" style={{ gap: 12, display: fail ? undefined : 'none' }}>
          <div className="warn">{t(fail === 'denied' ? (IOS ? 'selfie_denied_ios' : 'selfie_denied_android') : 'selfie_failed')}</div>
          <label className="btn primary block selfie-go" aria-disabled={busy}><Icon name="camera" /> {busy ? t('wait') : t('selfie_phone_camera')}
            <input type="file" accept="image/*" capture="user" hidden disabled={busy} onChange={(e) => { fromPhone(e.target.files?.[0]); e.target.value = '' }} /></label>
          {bad && <div className="error">{t('selfie_bad')}</div>}
          <button type="button" className="btn block" onClick={start}>{t('selfie_again')}</button>
          <button type="button" className="btn block" onClick={() => { stop(); onDone({ how: 'none', reason: fail }) }}>{t('selfie_skip')}</button>
        </div>
        <p className="sub" style={{ margin: '10px 0 0', textAlign: 'center' }}>{t('selfie_privacy')}</p>
      </div>
    </div>
  )
}

import { useEffect, useState } from 'react'
import { compressImage } from '../lib/compressImage'
import { supabase } from '../lib/supabase'
import { useLang } from '../lib/i18n.jsx'
import Icon from './Icon.jsx'

// Home-page card asking for the employee's CV ("a chance for promotion and growth") in his own language.
// Shown to everyone the company asks (not cashiers / drivers by default). Stays until a CV is sent; AI reads it for HR.
export default function CvCard({ employeeId }) {
  const { t } = useLang()
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const load = () => supabase.rpc('my_cv_status').then(({ data, error }) => setSt(error ? null : data))
  useEffect(() => { load() }, [])

  if (!st?.needed && !st?.cv) return null
  const cv = st.cv

  const upload = async (raw) => {
    if (!raw) return
    setBusy(true); setErr('')
    try {
      const file = await compressImage(raw, 'doc')
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg'
      const path = `${employeeId}/cv/${Date.now()}.${ext}`
      const { error } = await supabase.storage.from('employee-docs').upload(path, file, { contentType: file.type || undefined })
      if (error) throw error
      const { data: id, error: e2 } = await supabase.rpc('register_my_cv', { p_path: path })
      if (e2) throw e2
      setSt({ ...st, cv: { id, status: 'reading' } })
      const { data } = await supabase.functions.invoke('read-cv', { body: { cv_id: id } })
      setSt({ ...st, cv: { id, status: data?.ok ? (data.is_cv ? 'read' : 'failed') : 'failed' } })
    } catch {
      setErr(t('cv_failed'))
    }
    setBusy(false)
  }

  const done = cv && cv.status !== 'failed'
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, ...(done ? {} : { borderColor: '#D69E2E', background: '#FFFAEB' }) }}>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <Icon name="doc" />
        <div className="grow">
          <strong>{done ? t('cv_done') : t('cv_title')}</strong>
          {!done && <div className="sub">{t('cv_sub')}</div>}
        </div>
      </div>
      {cv?.status === 'failed' && <div className="warn">{t('cv_failed')}</div>}
      {err && <div className="error">{err}</div>}
      <label className={'btn block' + (done ? '' : ' primary')} style={{ cursor: busy ? 'wait' : 'pointer' }}>
        <Icon name="camera" /> {busy ? t('wait') : done ? t('cv_replace') : t('cv_upload')}
        <input type="file" accept="image/*,application/pdf" hidden disabled={busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
      </label>
    </div>)
}

import { useCallback, useEffect, useState } from 'react'
import { supabase, fmtDate, errMsg } from '../lib/supabase'
import { useAccess } from '../lib/access.jsx'
import SignaturePad, { uploadSignature } from '../components/SignaturePad.jsx'
import { useLang, ErrorText } from '../lib/i18n.jsx'

// Every employee: send a signed resignation online (21 Dec 2026, Badr). It lands with the owners in «الشؤون القانونية».
export default function Resignation() {
  const { access } = useAccess()
  const { t } = useLang()
  const [rows, setRows] = useState(null)
  const [last, setLast] = useState('')
  const [reason, setReason] = useState('')
  const [signed, setSigned] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const empId = access?.employee?.id
  const load = useCallback(async () => {
    const { data } = await supabase.from('resignations').select('*').eq('employee_id', empId).order('submitted_at', { ascending: false }).limit(5)
    setRows(data || [])
  }, [empId])
  useEffect(() => { load() }, [load])

  const send = async () => {
    if (!signed) { setErr(t('must_sign')); setConfirm(false); return }
    setBusy(true); setErr('')
    try {
      const sig = await uploadSignature(empId)
      const { error } = await supabase.rpc('submit_resignation', { p_reason: reason || null, p_last_day: last || null, p_signature_path: sig })
      if (error) throw error
      setConfirm(false); setReason(''); setLast(''); load()
    } catch (e) { setErr(errMsg(e)) }
    setBusy(false)
  }
  const open = rows?.find((r) => r.status === 'pending')

  return (
    <div className="grid" style={{ gap: 16, maxWidth: 560 }}>
      <div className="page-head"><h1>{t('nav_resignation')}</h1></div>
      {rows === null ? <div className="center"><div className="spinner" /></div> : open ? (
        <div className="card grid" style={{ gap: 10 }}>
          <div className="warn">{t('resign_pending')}</div>
          <div className="sub">{t('resign_sent_on', { d: fmtDate(open.submitted_at) })}</div>
          <button type="button" className="btn" disabled={busy} onClick={async () => {
            setBusy(true); const { error } = await supabase.rpc('withdraw_resignation', { p_id: open.id }); setBusy(false)
            if (error) setErr(errMsg(error)); else load()
          }}>{t('resign_withdraw')}</button>
          <ErrorText text={err} />
        </div>
      ) : (
        <div className="card form">
          <div className="notice">{t('resign_intro')}</div>
          <div className="sub">{t('resign_notice')}</div>
          <div className="field"><label htmlFor="rs-last">{t('resign_last_day')}</label><input id="rs-last" type="date" className="input" value={last} onChange={(e) => setLast(e.target.value)} /></div>
          <div className="field"><label htmlFor="rs-reason">{t('resign_reason')}</label><textarea id="rs-reason" className="input" style={{ height: 90, paddingTop: 10 }} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <SignaturePad onChange={(empty) => setSigned(!empty)} />
          <ErrorText text={err} />
          {confirm ? (
            <div className="grid" style={{ gap: 8 }}>
              <div className="warn">{t('resign_confirm')}</div>
              <div className="row"><button type="button" className="btn primary" disabled={busy} onClick={send}>{busy ? t('sending') : t('resign_yes')}</button>
                <button type="button" className="btn" onClick={() => setConfirm(false)}>{t('close')}</button></div>
            </div>
          ) : <button type="button" className="btn primary block" onClick={() => setConfirm(true)}>{t('resign_send')}</button>}
        </div>
      )}
      {(rows || []).filter((r) => r.status !== 'pending').map((r) => (
        <div key={r.id} className="card sub">
          {r.status === 'accepted' ? t('resign_accepted', { d: fmtDate(r.agreed_last_day) }) : r.status === 'rejected' ? t('resign_rejected') : t('resign_withdrawn')}
          {r.decision_note ? ` — ${r.decision_note}` : ''} · {fmtDate(r.submitted_at)}
        </div>
      ))}
    </div>
  )
}

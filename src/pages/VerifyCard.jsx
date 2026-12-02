import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

// Public page behind the QR on a staff card: shows whether the card belongs to a current LoCarb employee.
export default function VerifyCard() {
  const token = decodeURIComponent(window.location.pathname.split('/verify/')[1] || '').replace(/\/.*$/, '')
  const [r, setR] = useState(undefined)
  useEffect(() => { supabase.rpc('verify_card', { p_token: token }).then(({ data }) => setR(data || null)) }, [token])
  const ok = r?.active
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: 'var(--bg)' }}>
      <div className="card" style={{ maxWidth: 380, width: '100%', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontWeight: 800, fontSize: 22, color: '#1F6B45' }}>Lo<span style={{ fontWeight: 400 }}>Carb</span> Kuwait</div>
        {r === undefined && <div className="sub">…</div>}
        {r !== undefined && (ok ? <>
          <div style={{ fontSize: 44 }}>✅</div>
          <strong style={{ fontSize: 18 }}>موظف حالي · Current employee</strong>
          <div style={{ fontSize: 18 }}>{r.name}</div>
          {r.name_ar && <div>{r.name_ar}</div>}
          <div className="sub">{[r.job_title, r.branch_en || r.branch].filter(Boolean).join(' · ')}</div>
        </> : <>
          <div style={{ fontSize: 44 }}>❌</div>
          <strong style={{ fontSize: 18 }}>البطاقة غير صالحة · Card not valid</strong>
          <div className="sub">{r ? 'هذا الشخص لم يعد يعمل لدى لوكارب.' : 'لا يوجد موظف بهذه البطاقة.'}</div>
        </>)}
      </div>
    </div>)
}

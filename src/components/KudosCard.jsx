import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLang } from '../lib/i18n.jsx'

// "Last honour" card on the home page: the latest staff_kudos row, in the employee's language.
export default function KudosCard() {
  const { lang, dir } = useLang()
  const [k, setK] = useState(null)
  const [pic, setPic] = useState('')
  useEffect(() => {
    let alive = true
    supabase.from('staff_kudos').select('*').gte('created_at', new Date(Date.now() - 45 * 864e5).toISOString())
      .order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => {
        const row = data?.[0]; if (!alive || !row) return
        setK(row)
        if (row.image_path) supabase.storage.from('profile-pics').createSignedUrl(row.image_path, 3600).then(({ data: u }) => alive && setPic(u?.signedUrl || ''))
      })
    return () => { alive = false }
  }, [])
  if (!k) return null
  const pick = (o, fb) => (o && (o[lang] || o.en || o.ar)) || fb || ''
  const head = { ar: 'آخر تكريم', en: 'Latest honour', ne: 'पछिल्लो सम्मान', hi: 'नवीनतम सम्मान' }[lang] || 'Latest honour'
  return (
    <div className="card" dir={dir} style={{ display: 'flex', gap: 12, alignItems: 'center', borderInlineStart: '5px solid #F6B73C', background: 'linear-gradient(90deg, rgba(246,183,60,.14), transparent)' }}>
      {pic ? <img src={pic} alt="" style={{ width: 58, height: 58, borderRadius: '50%', objectFit: 'cover', border: '3px solid #F6B73C', flex: 'none' }} /> : <div style={{ fontSize: 34, flex: 'none' }}>🏆</div>}
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="sub" style={{ fontWeight: 600 }}>🏆 {head}</div>
        <strong style={{ display: 'block' }}>{pick(k.name_tr, k.name)}</strong>
        <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{pick(k.reason_tr)}{k.amount_kd ? ` · ${k.amount_kd} KD ⭐` : ''}</div>
      </div>
    </div>
  )
}

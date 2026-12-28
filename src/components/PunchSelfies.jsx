import { useEffect, useState } from 'react'
import { supabase, fmtTime } from '../lib/supabase'
import Avatar from './Avatar.jsx'
import Icon from './Icon.jsx'

const WHY = { denied: 'الكاميرا مقفولة في جواله', no_camera: 'ما فيه كاميرا', failed: 'الكاميرا ما اشتغلت', upload: 'الصورة ما وصلت (نت ضعيف)' }

// Photos of one day's phone punches: { on, urls, by: { employee_id: [punch, …] } }. The database only returns people this manager may see.
// on = the photos were in use that day, so a punch without one means something.
export async function loadSelfies(date) {
  const { data } = await supabase.from('attendance').select('id,employee_id,check_in_at,check_out_at,method,punch_selfies(kind,how,reason,path,created_at)').eq('work_date', date).eq('method', 'app').order('check_in_at').limit(1000)
  const by = {}, paths = []
  for (const a of data || []) {
    (by[a.employee_id] ||= []).push(a)
    for (const s of a.punch_selfies) if (s.path) paths.push(s.path)
  }
  const urls = {}
  for (let i = 0; i < paths.length; i += 500) {
    const { data: u } = await supabase.storage.from('punch-selfies').createSignedUrls(paths.slice(i, i + 500), 3600)
    for (const x of u || []) if (x.signedUrl) urls[x.path] = x.signedUrl
  }
  return { on: (data || []).some((a) => a.punch_selfies.length), urls, by }
}
const of = (a, kind) => a.punch_selfies.find((s) => s.kind === kind)
// punches that should have a photo and don't
export const missing = (punches) => (punches || []).reduce((n, a) => n + (of(a, 'in')?.how === 'none' || !of(a, 'in') ? 1 : 0) + (a.check_out_at && (of(a, 'out')?.how === 'none' || !of(a, 'out')) ? 1 : 0), 0)

export function SelfieThumb({ punches, urls, onClick }) {
  const last = [...(punches || [])].reverse().flatMap((a) => [of(a, 'out'), of(a, 'in')]).find((s) => s?.path && urls[s.path])
  if (last) return <button type="button" className="selfie-thumb" onClick={onClick} aria-label="صور البصمة"><img src={urls[last.path]} alt="" loading="lazy" /></button>
  return <button type="button" className="selfie-thumb none" onClick={onClick} aria-label="بدون صورة"><Icon name="camera" size={20} /></button>
}

function Shot({ s, url, at, label }) {
  const note = !s ? 'بدون صورة' : s.how === 'none' ? WHY[s.reason] || 'بدون صورة' : !s.path ? 'انمسحت بعد 45 يوم' : null
  return <figure><div className="pic">{url ? <img src={url} alt={label} /> : <span style={{ padding: 10 }}>{note || '…'}</span>}</div>
    <figcaption><strong>{label}</strong> <span className="num">{fmtTime(at)}</span>{s?.how === 'file' && <div className="sub">من كاميرا الجوال، مو من الصفحة</div>}</figcaption></figure>
}

// One person: profile photo beside the punch photos, then on to the next person.
export function SelfieSheetView({ people, index, urls, by, onIndex, onClose }) {
  const p = people[index]
  const [big, setBig] = useState(null)
  useEffect(() => { setBig(null); supabase.storage.from('profile-pics').createSignedUrl(p.pic || '-', 3600).then(({ data }) => setBig(p.pic ? data?.signedUrl || null : null)) }, [p.employee_id, p.pic])
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet">
        <div className="sheet-head"><div className="row" style={{ gap: 10 }}><Avatar name={p.full_name} path={p.pic} size={40} /><div><h2 style={{ fontSize: 18 }}>{p.full_name}</h2><div className="sub">{p.job_title}</div></div></div>
          <button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><Icon name="x" /></button></div>
        <div className="selfie-pair">
          <figure><div className="pic">{big ? <img src={big} alt="صورته في الملف" /> : <span style={{ padding: 10 }}>ما له صورة في ملفه</span>}</div><figcaption><strong>صورته في الملف</strong></figcaption></figure>
          {(by[p.employee_id] || []).flatMap((a) => [
            <Shot key={a.id + 'i'} s={of(a, 'in')} url={urls[of(a, 'in')?.path]} at={a.check_in_at} label="حضور" />,
            a.check_out_at && <Shot key={a.id + 'o'} s={of(a, 'out')} url={urls[of(a, 'out')?.path]} at={a.check_out_at} label="انصراف" />])}
        </div>
        <div className="row" style={{ marginTop: 16, justifyContent: 'space-between' }}>
          <button type="button" className="btn" disabled={index === 0} onClick={() => onIndex(index - 1)}>السابق</button>
          <span className="sub num">{index + 1} / {people.length}</span>
          <button type="button" className="btn primary" disabled={index === people.length - 1} onClick={() => onIndex(index + 1)}>التالي</button>
        </div>
      </div>
    </div>)
}

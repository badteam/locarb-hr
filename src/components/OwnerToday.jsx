import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, fmtDate, fmtTime } from '../lib/supabase'

// Owners' «لوحة اليوم»: the first thing an owner sees on the home page.
// Everything comes from owner_today(), which refuses anyone who isn't an owner (checked in the database),
// so the private part (stock gaps, voids per cashier, punches outside the branch) never reaches other staff.

const kwHour = () => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kuwait' }).format(new Date()))
const LINES = [
  'هذي خلاصة يومك، والتفاصيل كلها تحت إيدك.',
  'نتمنى لك يوم مليان خير وبركة.',
  'كل شي في الشركة اليوم قدامك في صفحة وحدة.',
  'الله يوفقك ويبارك في شغلك.',
  'نورت الشركة، تفضل هذا ملخص اليوم.',
]
// "عبد الله الجويسري" -> "عبد الله", "بدر" -> "بدر"
const firstName = (full) => {
  const w = String(full || '').trim().split(/\s+/)
  return (w[0] === 'عبد' || w[0] === 'أبو') && w[1] ? `${w[0]} ${w[1]}` : w[0]
}
const kd = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 })
const KIND = { count: 'جرد', protein: 'بروتين', cashier: 'كاشير', odd_hours: 'وقت غريب', waste: 'هدر', consumption: 'استهلاك', invoice: 'فاتورة', payment: 'دفع', price: 'سعر', sales: 'مبيعات', manual: 'يدوي' }

export function OwnerGreeting({ name }) {
  const h = kwHour()
  const line = LINES[new Date().getDate() % LINES.length]
  return (
    <div>
      <h1 style={{ fontSize: 21 }}>{h < 12 ? 'صباح الخير' : 'مساء الخير'} يا أستاذ {firstName(name)}</h1>
      <div className="sub">{line}</div>
      <div className="sub">{fmtDate(new Date())}</div>
    </div>
  )
}

export default function OwnerToday() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => {
    supabase.rpc('owner_today').then(({ data, error }) => { if (error) setErr(error.message); else setD(data) })
  }, [])

  if (err) return <div className="error">ما قدرت أجيب لوحة اليوم: {err}</div>
  if (!d) return <div className="card sub">جاري تجهيز لوحة اليوم…</div>

  const s = d.staff || {}, p = d.pending || {}, x = d.secret || {}
  const totalSales = (d.sales || []).reduce((a, b) => a + Number(b.net || 0), 0)
  const totalWeek = (d.sales || []).reduce((a, b) => a + Number(b.last_week || 0), 0)
  const diff = totalWeek ? Math.round(((totalSales - totalWeek) / totalWeek) * 100) : null

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <section>
        <h2 style={{ fontSize: 17, marginBottom: 8 }}>الموظفين اليوم</h2>
        <div className="grid stats">
          <Link to="/attendance/board" className="card stat primary" style={{ textDecoration: 'none' }}><div className="label">حاضرين</div><div className="value">{s.present}</div></Link>
          <div className="card stat"><div className="label">متأخرين</div><div className="value" style={{ color: 'var(--amber)' }}>{s.late}</div></div>
          <Link to="/attendance/board" className="card stat" style={{ textDecoration: 'none', color: 'inherit' }}><div className="label">غايبين</div><div className="value" style={{ color: 'var(--red)' }}>{s.absent}</div></Link>
          <div className="card stat"><div className="label">ما بدا دوامهم</div><div className="value">{s.not_started}</div></div>
          <div className="card stat"><div className="label">إجازة أو أوف</div><div className="value">{s.off}</div></div>
        </div>
      </section>

      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h2 style={{ fontSize: 17 }}>مبيعات {d.sales_day ? fmtDate(d.sales_day) : ''}</h2>
          {diff !== null && <span className={'pill ' + (diff < 0 ? 'red' : 'ok')}>{diff >= 0 ? '+' : ''}{diff}% عن نفس اليوم الأسبوع اللي فات</span>}
        </div>
        <div style={{ fontSize: 26, fontWeight: 700 }}>{kd(totalSales)} د.ك</div>
        <div className="list">
          {(d.sales || []).map((b) => {
            const c = b.last_week ? Math.round(((b.net - b.last_week) / b.last_week) * 100) : null
            return (
              <div key={b.name} className="list-item">
                <div className="grow"><strong>{b.name}</strong><div className="sub">{b.orders} طلب</div></div>
                <span className="ltr">{kd(b.net)} د.ك</span>
                {c !== null && <span className={'pill ' + (c < -10 ? 'red' : c < 0 ? 'amber' : 'ok')}>{c >= 0 ? '+' : ''}{c}%</span>}
              </div>
            )
          })}
        </div>
        <div className="sub">من فودكس، آخر يوم مكتمل.</div>
      </section>

      {(p.leaves + p.corrections + p.overtime + p.missed) > 0 && (
        <section className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          {p.leaves > 0 && <Link to="/leaves" className="warn"><strong>{p.leaves}</strong> طلب إجازة ينتظر</Link>}
          {p.corrections > 0 && <Link to="/corrections" className="warn"><strong>{p.corrections}</strong> طلب نسيان بصمة</Link>}
          {p.missed > 0 && <Link to="/corrections" className="warn"><strong>{p.missed}</strong> بصمة ناقصة عند الموظفين</Link>}
          {p.overtime > 0 && <Link to="/overtime" className="warn"><strong>{p.overtime}</strong> إضافي ينتظر الموافقة</Link>}
        </section>
      )}

      <section className="card" style={{ borderInlineStart: '5px solid var(--red)' }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <h2 style={{ fontSize: 17 }}>🔒 للملاك فقط</h2>
          <span className="sub">ما يشوفه أي موظف ثاني</span>
        </div>

        <h3 style={{ fontSize: 15, margin: '10px 0 4px' }}>تنبيهات المراقب (آخر ٤٨ ساعة: {x.alerts_48h})</h3>
        {(x.alerts || []).length === 0 ? <div className="empty">ما فيه تنبيهات ✓</div> : (
          <div className="list">
            {x.alerts.map((a, i) => (
              <div key={i} className="list-item">
                <span className={'pill ' + (a.severity === 'high' ? 'red' : 'amber')}>{KIND[a.kind] || a.kind}</span>
                <div className="grow"><div style={{ fontWeight: 500 }}>{a.title}</div><div className="sub">{fmtTime(a.created_at)}</div></div>
              </div>
            ))}
          </div>
        )}
        <Link to="/inventory/monitor" className="sub" style={{ color: 'var(--green)' }}>كل التنبيهات ‹</Link>

        <h3 style={{ fontSize: 15, margin: '14px 0 4px' }}>إلغاءات ومرتجعات الكاشير {x.voids_week ? `(أسبوع لين ${fmtDate(x.voids_week)})` : ''}</h3>
        {(x.voids || []).length === 0 ? <div className="empty">ما فيه إلغاءات</div> : (
          <div className="list">
            {x.voids.map((v, i) => (
              <div key={i} className="list-item">
                <div className="grow"><strong>{v.cashier}</strong><div className="sub">{v.branch}</div></div>
                <span className="ltr">{Number(v.void_amount || 0).toFixed(3)} د.ك</span>
                {Number(v.return_amount) > 0 && <span className="pill amber">مرتجع {Number(v.return_amount).toFixed(3)}</span>}
              </div>
            ))}
          </div>
        )}

        <h3 style={{ fontSize: 15, margin: '14px 0 4px' }}>بصمات من برا الفرع اليوم ({s.outside})</h3>
        {(x.outside || []).length === 0 ? <div className="empty">ولا وحدة ✓</div> : (
          <div className="list">
            {x.outside.map((o, i) => (
              <div key={i} className="list-item">
                <div className="grow"><strong>{o.full_name}</strong><div className="sub">{o.branch || '—'}</div></div>
                <span className="sub">{fmtTime(o.check_in_at)}</span>
              </div>
            ))}
          </div>
        )}
        {x.corrections_today > 0 && <div className="sub" style={{ marginTop: 8 }}>طلبات تعديل بصمة انرسلت اليوم: {x.corrections_today}</div>}
      </section>

      <div className="grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Link to="/dashboard" className="btn">لوحة المدراء</Link>
        <a href="https://locarbkw.com/my/council/" className="btn">مجلس الشركاء</a>
      </div>
    </div>
  )
}

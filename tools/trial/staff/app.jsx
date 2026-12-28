import { useEffect, useState } from 'react'
import { MemoryRouter, Routes, Route, NavLink, Navigate } from 'react-router-dom'
import { AccessProvider, useAccess } from '../../../src/lib/access.jsx'
import { LangProvider } from '../../../src/lib/i18n.jsx'
import Home from '../../../src/pages/Home.jsx'
import AttendanceBoard from '../../../src/pages/AttendanceBoard.jsx'
import LegalForms from '../../../src/pages/legal/LegalForms.jsx'
import { signIn, run } from '../src/shim.js'

const ID = (n) => `00000000-0000-4000-9000-0000000000${n}`
const PEOPLE = [['05', 'موظفة: نورة'], ['02', 'مدير الفرع'], ['01', 'مالك']]
// the frame has no location: the trial stands inside the trial branch
try { Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok) => setTimeout(() => ok({ coords: { latitude: 29.3, longitude: 48, accuracy: 10 } }), 200) } }) } catch { /* keep the browser's own */ }

const Outside = () => <div className="card empty">هالصفحة مو داخل نسخة التجربة.</div>
const TASK = {
  '/': 'اضغط زر البصمة وصوّر نفسك. بعدها بدّل فوق إلى «مدير الفرع» وشوف صورتك.',
  '/attendance': 'اضغط أي صورة وقارنها بصورة الملف. واحد من الموظفين بصم عنه زميله.',
  '/forms': 'افتح «مخالصة نهائية» واختر سالم، واكتب آخر يوم والسبب. وجرّب فهد بعد، ملفه بدون تاريخ تعيين.',
}
function Bar({ who, setWho, nav, again }) {
  const [said, setSaid] = useState('')
  const [, tick] = useState(0)
  useEffect(() => { setSaid('') }, [who])
  const sql = async (q, t) => { await run(q, [], { admin: true }); setSaid(t); again(); tick((x) => x + 1) }
  const mine = `employee_id = '00000000-0000-4000-8000-000000000005'`
  return <header className="trial-head no-print">
    <div className="trial-bar"><p><strong>نسخة تجربة</strong> أسماء وأرقام من الخيال، وما تلمس النظام. صورتك تبقى في هالصفحة وتنمسح لما تسكرها.</p>
      <label>ادخل كـ <select value={who} onChange={(e) => setWho(e.target.value)}>{PEOPLE.map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></label></div>
    <nav>{nav.map(([to, l]) => <NavLink key={to} to={to} end>{l}</NavLink>)}</nav>
    {who === '05' && <div className="trial-bar" style={{ paddingBottom: 10, justifyContent: 'flex-start' }}>
      <button className="chip" onClick={() => sql(`update attendance set check_in_at = check_in_at - interval '8 hours' where ${mine} and check_out_at is null`, 'قدّمنا الوقت 8 ساعات. جرّب الانصراف.')}>عدّت 8 ساعات</button>
      <button className="chip" onClick={() => sql(`delete from attendance where ${mine}`, 'انمسحت بصمة التجربة.')}>ابدأ من جديد</button>{said && <span role="status">{said}</span>}</div>}
  </header>
}
function Shell({ who, setWho }) {
  const { access, loading } = useAccess()
  const [n, setN] = useState(0)
  if (loading || !access) return <div className="empty"><span className="spinner" /></div>
  const nav = who === '05' ? [['/', 'صفحتي']] : who === '02' ? [['/attendance', 'الحضور والغياب']] : [['/forms', 'النماذج القانونية'], ['/attendance', 'الحضور والغياب']]
  return <LangProvider employee={access.employee}><MemoryRouter key={who} initialEntries={[nav[0][0]]}>
    <Bar who={who} setWho={setWho} nav={nav} again={() => setN((x) => x + 1)} />
    <div className="trial-body"><Routes>{Object.entries(TASK).map(([p, t]) => <Route key={p} path={p} element={<p className="notice" style={{ marginTop: 0 }}>{t}</p>} />)}<Route path="*" element={null} /></Routes>
      <main className="trial-main"><Routes>
        <Route path="/" element={who === '05' ? <Home key={n} /> : <Navigate to={nav[0][0]} replace />} />
        <Route path="/attendance" element={who === '05' ? <Outside /> : <AttendanceBoard />} />
        <Route path="/forms" element={who === '01' ? <LegalForms me={access.employee.id} /> : <Outside />} />
        <Route path="*" element={<Outside />} />
      </Routes></main></div></MemoryRouter></LangProvider>
}
signIn(ID('05'))
export default function Trial() {
  const [who, setWho] = useState('05')
  const [note, setNote] = useState('')
  useEffect(() => { window.print = () => { setNote('الطباعة تشتغل في النظام نفسه. هني تشوف شكل الورقة بس.'); setTimeout(() => setNote(''), 3500) } }, [])
  return <><AccessProvider key={who}><Shell who={who} setWho={(n) => { signIn(ID(n)); setWho(n) }} /></AccessProvider>{note && <div className="trial-note" role="status">{note}</div>}</>
}

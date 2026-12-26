import { useEffect, useState } from 'react'
import { MemoryRouter, Routes, Route, NavLink, Link, Navigate, useParams, useNavigate, useLocation } from 'react-router-dom'
import { AccessProvider, useAccess } from '../../../src/lib/access.jsx'
import { LangProvider } from '../../../src/lib/i18n.jsx'
import { supabase, fmtDate } from '../../../src/lib/supabase'
import { AI_MSG } from '../../../src/lib/docs'
import { kwd, PAY_METHOD, PAY_STATUS } from '../../../src/lib/inv'
import SmartUpload from '../../../src/pages/SmartUpload.jsx'
import Invoices from '../../../src/pages/inventory/Invoices.jsx'
import SupplierProfile from '../../../src/pages/inventory/SupplierProfile.jsx'
import Payroll from '../../../src/pages/Payroll.jsx'
import Payslips from '../../../src/pages/Payslips.jsx'
import { SAMPLES, samplePaper } from './samples.js'
import { pdfPages } from './reader.js'
import { signIn, blobOf } from './shim.js'

AI_MSG.trial_no_reader = 'قراءة ورقة من عندك تشتغل إذا سمحت للصفحة تستخدم حسابك في Claude. جرّب ورقة جاهزة، أو اكتب البيانات بنفسك.'
const PEOPLE = [['01', 'مالك'], ['02', 'مدير HR'], ['03', 'مسؤول المخزون'], ['05', 'موظفة عادية']].map(([n, l]) => [`00000000-0000-4000-9000-0000000000${n}`, l])

// stored files open inside the page: a new window and the printer are not available here
function Viewer() {
  const [show, setShow] = useState(null), [note, setNote] = useState('')
  useEffect(() => {
    const say = (t) => { setNote(t); setTimeout(() => setNote(''), 3500) }
    window.open = (url) => { Promise.resolve(blobOf(url)).then(async (b) => setShow(b.type === 'application/pdf' ? (await pdfPages(b, 5)).map((x) => URL.createObjectURL(x)) : [url])).catch(() => say('ما انفتحت الورقة')); return null }
    window.print = () => say('الطباعة تشتغل في النظام نفسه. هني تشوف شكل الورقة بس.')
    const click = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) say('التنزيل يشتغل في النظام نفسه.'); else click.call(this) }
    return () => { HTMLAnchorElement.prototype.click = click }
  }, [])
  return <>{note && <div className="trial-note" role="status">{note}</div>}
    {show && <div className="overlay" style={{ alignItems: 'center', zIndex: 80 }} onClick={() => setShow(null)}><div className="trial-paper">{show.map((u) => <img key={u} src={u} alt="الورقة" />)}<button className="btn" onClick={() => setShow(null)}>إغلاق</button></div></div>}</>
}

// Ready papers: put into the page's own file box, as if picked from the phone
function Tray() {
  const nav = useNavigate(), { pathname } = useLocation(), { can } = useAccess()
  const [open, setOpen] = useState(true)
  if (!can('supplier_payments') && !can('manage_payroll')) return null
  const give = async (s) => {
    const file = await samplePaper(s)
    const boxes = () => [...document.querySelectorAll('.overlay input[type=file]'), ...document.querySelectorAll('.trial-main input[type=file]')]
    if (!boxes().length) nav('/smart')
    for (let i = 0; i < 40 && !boxes().length; i++) await new Promise((r) => setTimeout(r, 50))
    const box = boxes()[0]; if (!box) return
    const t = new DataTransfer(); t.items.add(file)
    box.files = t.files; box.dispatchEvent(new Event('change', { bubbles: true }))
  }
  return <section className="trial-tray" data-path={pathname}>
    <button className="trial-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>أوراق جاهزة للتجربة <span>{open ? 'إخفاء' : 'إظهار'}</span></button>
    {open && <div className="trial-papers">{SAMPLES.map((s) => <button key={s.id} onClick={() => give(s)}><strong>{s.label}</strong><small>{s.hint}</small></button>)}</div>}
  </section>
}

function Suppliers() {
  const [rows, setRows] = useState([])
  useEffect(() => { Promise.all([supabase.from('suppliers').select('id,name').order('name'), supabase.from('purchase_invoices').select('supplier_id,total_due,paid_amount').eq('status', 'approved')]).then(([s, i]) =>
    setRows((s.data || []).map((x) => ({ ...x, owed: (i.data || []).filter((v) => v.supplier_id === x.id).reduce((a, v) => a + Number(v.total_due) - Number(v.paid_amount), 0) })))) }, [])
  return <div style={{ maxWidth: 760 }}><div className="page-head"><h1>الموردين</h1></div><div className="card list" style={{ padding: '4px 14px' }}>{rows.map((r) => (
    <Link key={r.id} to={`/inventory/suppliers/${r.id}?tab=payments`} className="list-item" style={{ textDecoration: 'none', color: 'inherit' }}><strong className="grow">{r.name}</strong><span className="sub">باقي</span><span className="num">{kwd(r.owed)}</span></Link>))}</div></div>
}
function Invoice() {
  const { id } = useParams(), [v, setV] = useState(null), [pays, setPays] = useState([])
  useEffect(() => { supabase.from('purchase_invoices').select('*,suppliers(name)').eq('id', id).maybeSingle().then(({ data }) => setV(data)); supabase.from('supplier_payments').select('*').eq('invoice_id', id).order('paid_at').then(({ data }) => setPays(data || [])) }, [id])
  if (!v) return <div className="empty"><span className="spinner" /></div>
  const st = PAY_STATUS[v.payment_status]
  return <div className="form" style={{ maxWidth: 760 }}><div className="page-head" style={{ marginBottom: 0 }}><div><h1>فاتورة {v.invoice_no}</h1><div className="sub">{v.suppliers?.name} · {fmtDate(v.invoice_date)}</div></div><span className={'pill ' + st[0]}>{st[1]}</span></div>
    <div className="grid stats">{[['المبلغ', v.total_due], ['المدفوع', v.paid_amount], ['الباقي', v.total_due - v.paid_amount]].map(([l, n]) => <div key={l} className="card stat"><div className="label">{l}</div><div className="value num">{kwd(n)}</div></div>)}</div>
    <div className="card list" style={{ padding: '4px 14px' }}>{pays.length ? pays.map((p) => <div key={p.id} className="list-item"><span className="grow">{PAY_METHOD[p.method]} · {fmtDate(p.paid_at)}</span>{p.receipt_path && <button className="chip" onClick={async () => { const { data } = await supabase.storage.from('invoices').createSignedUrl(p.receipt_path, 60); if (data) window.open(data.signedUrl) }}>الوصل</button>}<strong className="num">{kwd(p.amount)}</strong></div>) : <div className="empty">ما فيه دفعات</div>}</div>
    <div className="sub">صفحة الفاتورة الكاملة في النظام ما تغيّرت، فاختصرناها هني.</div></div>
}
const Outside = () => <div className="card empty">هالصفحة مو داخل نسخة التجربة.</div>

function Shell({ who, setWho }) {
  const { access, loading, can, canMoney } = useAccess()
  if (loading || !access) return <div className="empty"><span className="spinner" /></div>
  const smart = can('manage_documents') || can('manage_suppliers') || can('supplier_payments') || can('manage_payroll')
  const nav = [smart && ['/smart', 'رفع ذكي'], can('manage_suppliers') && ['/inventory/invoices?tab=unpaid', 'فواتير الموردين'], can('manage_suppliers') && canMoney && ['/inventory/suppliers', 'الموردين'], can('manage_payroll') && ['/payroll', 'الرواتب'], ['/payslips', 'كشوف راتبي']].filter(Boolean)
  return <LangProvider employee={access.employee}><MemoryRouter key={who} initialEntries={[nav[0][0]]}>
    <header className="trial-head no-print">
      <div className="trial-bar"><p><strong>نسخة تجربة</strong> أسماء وأرقام من الخيال، وما تلمس النظام. تحديث الصفحة يرجّعها من الأول.</p>
        <label>ادخل كـ <select value={who} onChange={(e) => setWho(e.target.value)}>{PEOPLE.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></label></div>
      <nav>{nav.map(([to, l]) => <NavLink key={to} to={to}>{l}</NavLink>)}</nav>
    </header>
    <div className="trial-body"><Tray /><main className="trial-main"><Routes>
      <Route path="/smart" element={smart ? <SmartUpload /> : <Outside />} /><Route path="/inventory/invoices" element={<Invoices />} /><Route path="/inventory/invoices/:id" element={<Invoice />} />
      <Route path="/inventory/suppliers" element={<Suppliers />} /><Route path="/inventory/suppliers/:id" element={<SupplierProfile />} />
      <Route path="/payroll" element={can('manage_payroll') ? <Payroll /> : <Outside />} /><Route path="/payslips" element={<Payslips />} /><Route path="/" element={<Navigate to={nav[0][0]} replace />} /><Route path="*" element={<Outside />} />
    </Routes></main></div></MemoryRouter></LangProvider>
}
signIn(PEOPLE[0][0])
export default function Trial() {
  const [who, setWho] = useState(PEOPLE[0][0])
  const change = (id) => { try { sessionStorage.removeItem('smart-upload') } catch { /* private mode */ } signIn(id); setWho(id) }
  return <><AccessProvider key={who}><Shell who={who} setWho={change} /></AccessProvider><Viewer /></>
}

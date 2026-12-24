import { compressImage } from '../../lib/compressImage'
import { pdfToPages } from '../../lib/pdfPages'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase, todayKuwait, selectAll } from '../../lib/supabase'
import { useAccess } from '../../lib/access.jsx'
import { kwd, loadLookups, invErr, invoiceStage, STAGE, PAY_STATUS } from '../../lib/inv'
import Icon from '../../components/Icon.jsx'
import { ReceiptSheet } from './Receipts.jsx'
import Pager from '../../components/Pager.jsx'
import { usePaged } from '../../lib/usePaged'
import { useLang } from '../../lib/i18n.jsx'

// shrink phone photos before upload (keeps text sharp, avoids 10MB uploads)
// invoices / receipts / labels keep the readable document settings; goods photos pass 'photo'
export const compress = (file, kind = 'doc') => compressImage(file, kind)

export async function startRead(id) {
  const { data, error } = await supabase.functions.invoke('read-invoice', { body: { invoice_id: id } })
  if (error) {
    let body = {}
    try { body = await error.context?.json() } catch { /* ignore */ }
    return { error: body?.error || error.message }
  }
  return data
}

function NewInvoice({ onClose }) {
  const { tr, tn } = useLang()
  const nav = useNavigate()
  const [lookups, setLookups] = useState(null)
  const [files, setFiles] = useState([])
  const [goods, setGoods] = useState([])
  const [supplier, setSupplier] = useState('')
  const [branch, setBranch] = useState('')
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => { loadLookups().then((l) => { setLookups(l); setBranch(l.kitchen?.id || '') }) }, [])
  const previews = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null))

  const create = async (manual) => {
    setErr('')
    if (!manual && !files.length) { setErr(tr('صوّر الفاتورة أو اختار الصورة')); return }
    setBusy('saving')
    const { data: inv, error } = await supabase.from('purchase_invoices').insert({ branch_id: branch, supplier_id: supplier || null, status: 'draft' }).select().single()
    if (error) { setErr(tr(invErr(error))); setBusy(''); return }
    const paths = []
    // a big PDF goes up as one light image per page (any size works)
    const pages = []
    for (const x of files) pages.push(...await pdfToPages(x))
    for (let i = 0; i < pages.length; i++) {
      const f = await compress(pages[i])
      const ext = f.type === 'application/pdf' ? 'pdf' : f.type === 'image/png' ? 'png' : 'jpg'
      const path = `${inv.id}/${i + 1}-${Date.now()}.${ext}`
      const up = await supabase.storage.from('invoices').upload(path, f, { contentType: f.type || 'image/jpeg' })
      if (up.error) { setErr(tr('ما قدرنا نرفع الصورة: ') + up.error.message); setBusy(''); return }
      paths.push(path)
    }
    const gpaths = []
    for (let i = 0; i < goods.length; i++) {
      const f = await compress(goods[i], 'photo')
      const path = `${inv.id}/goods-${i + 1}-${Date.now()}.jpg`
      const up = await supabase.storage.from('invoices').upload(path, f, { contentType: f.type || 'image/jpeg' })
      if (!up.error) gpaths.push(path)
    }
    if (paths.length || gpaths.length) await supabase.from('purchase_invoices').update({ image_paths: paths, goods_photo_paths: gpaths }).eq('id', inv.id)
    if (paths.length && !manual) startRead(inv.id) // runs in the background; the detail page follows it
    nav(`/inventory/invoices/${inv.id}`)
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="sheet form">
        <div className="sheet-head"><h2 style={{ fontSize: 20 }}>{tr('استلام بضاعة من مورد')}</h2>
          <button type="button" className="icon-btn" aria-label={tr('إغلاق')} onClick={onClose} disabled={!!busy}><Icon name="x" /></button></div>
        <label className="upload" style={{ height: files.length ? 'auto' : 150, padding: files.length ? 8 : 0 }}>
          <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => setFiles([...files, ...e.target.files])} />
          {files.length === 0 ? <><Icon name="camera" size={30} /><strong style={{ fontSize: 15, color: 'var(--ink)' }}>{tr('صوّر الفاتورة')}</strong><span>{tr('أو اختار صورة أو ملف PDF. لو الفاتورة أكثر من صفحة صوّر كل صفحة.')}</span></> :
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', position: 'relative', zIndex: 1 }}>
              {files.map((f, i) => previews[i] ? <img key={i} src={previews[i]} alt="" style={{ position: 'static', width: 90, height: 120, objectFit: 'cover', borderRadius: 8 }} /> :
                <span key={i} className="thumb" style={{ width: 90, height: 120 }}>PDF</span>)}
              <span className="thumb" style={{ width: 90, height: 120, flexDirection: 'column' }}><Icon name="plus" />{tr('صفحة ثانية')}</span>
            </div>}
        </label>
        <label className="upload" style={{ height: goods.length ? 'auto' : 80, padding: goods.length ? 8 : 0 }}>
          <input type="file" accept="image/*" multiple onChange={(e) => setGoods([...goods, ...e.target.files])} />
          {goods.length === 0 ? <><Icon name="camera" /> <span><strong style={{ color: 'var(--ink)' }}>{tr('صوّر البضاعة')}</strong> {tr('كما وصلت (اختياري، ينفع بعدين)')}</span></> :
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', position: 'relative', zIndex: 1 }}>
              {goods.map((f, i) => <img key={i} src={URL.createObjectURL(f)} alt="" style={{ position: 'static', width: 70, height: 70, objectFit: 'cover', borderRadius: 8 }} />)}
              <span className="thumb" style={{ width: 70, height: 70 }}><Icon name="plus" /></span>
            </div>}
        </label>
        <div className="field"><label htmlFor="sp">{tr('المورد (اختياري، النظام يقراه من الفاتورة)')}</label>
          <select id="sp" className="input" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
            <option value="">{tr('يقراه النظام من الفاتورة')}</option>
            {lookups?.suppliers.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select></div>
        <div className="field"><label htmlFor="br">{tr('استلمتها في')}</label>
          <select id="br" className="input" value={branch} onChange={(e) => setBranch(e.target.value)}>
            {lookups?.stockBranches.map((b) => <option key={b.id} value={b.id}>{tn(b.name)}</option>)}
          </select></div>
        {err && <div className="error">{err}</div>}
        <button className="btn primary block" disabled={!!busy || !files.length} onClick={() => create(false)}>
          {busy ? <><span className="spinner" /> {tr('جاري الرفع…')}</> : tr('اقرا الفاتورة')}</button>
        <button className="btn" disabled={!!busy} onClick={() => create(true)}>{tr('إدخال يدوي بدون قراءة')}</button>
      </div>
    </div>
  )
}

const TABS = [
  ['receive', 'تنتظر الاستلام'], ['review', 'تنتظر المراجعة'], ['unpaid', 'غير مدفوعة'],
  ['approved', 'تمت المراجعة'], ['rejected', 'مرفوضة'], ['all', 'الكل'],
]
const OPEN_ST = ['draft', 'reading', 'review', 'failed']

export default function Invoices() {
  const { tr, fmtDate } = useLang()
  const { can, canMoney: money } = useAccess()
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState((money || params.get('tab') !== 'unpaid' ? params.get('tab') : null) || (can('approve_purchases') ? 'review' : can('supplier_payments') && money ? 'unpaid' : 'receive'))
  const [counts, setCounts] = useState({})
  const [receipt, setReceipt] = useState(false)
  const [creating, setCreating] = useState(params.get('new') === '1')
  const canCreate = can('manage_suppliers') || can('approve_purchases') || can('receive_goods')

  // one page at a time from the server, so older invoices are always reachable
  const pg = usePaged((from, to) => {
    // without see_money the list asks for no amounts at all
    let q = supabase.from('purchase_invoices').select(money
      ? 'id,invoice_no,invoice_date,status,received_at,created_at,supplier_name_read,total_due,paid_amount,payment_status,due_date,suppliers(name),employees:created_by(full_name),purchase_invoice_lines(qty,unit_price),discount'
      : 'id,invoice_no,invoice_date,status,received_at,created_at,supplier_name_read,suppliers(name),employees:created_by(full_name),purchase_invoice_lines(id)', { count: 'exact' })
      .eq('price_only', false)
    if (tab === 'receive') q = q.in('status', OPEN_ST).is('received_at', null)
    else if (tab === 'review') q = q.eq('status', 'review').not('received_at', 'is', null)
    else if (tab === 'unpaid') q = q.eq('status', 'approved').neq('payment_status', 'paid')
    else if (tab !== 'all') q = q.eq('status', tab)
    // unpaid: nearest due date first (no due date last)
    if (tab === 'unpaid') q = q.order('due_date', { ascending: true, nullsFirst: false })
    return q.order('created_at', { ascending: false }).order('id').range(from, to)
  }, [tab, money])
  const rows = pg.rows

  useEffect(() => {
    // badges: counted on the server instead of loading the invoices into the browser
    const head = () => supabase.from('purchase_invoices').select('id', { count: 'exact', head: true }).eq('price_only', false).in('status', OPEN_ST)
    const now = todayKuwait()
    Promise.all([
      head().is('received_at', null).then(({ count }) => count || 0),
      head().not('received_at', 'is', null).then(({ count }) => count || 0),
      // what we owe needs the amounts: every unpaid approved invoice (all pages)
      money ? selectAll(() => supabase.from('purchase_invoices').select('id,total_due,paid_amount,due_date').eq('price_only', false)
        .eq('status', 'approved').neq('payment_status', 'paid').order('id')).catch(() => []) : [],
    ]).then(([receive, review, unpaid]) => {
      const c = { receive, review, unpaid: unpaid.length, owed: 0, overdue: 0 }
      for (const r of unpaid) { c.owed += Number(r.total_due || 0) - Number(r.paid_amount || 0); if (r.due_date && r.due_date < now) c.overdue++ }
      setCounts(c)
    })
  }, [tab, money, pg.total])

  const total = (v) => v.total_due != null ? Number(v.total_due) : (v.purchase_invoice_lines || []).reduce((a, l) => a + l.qty * l.unit_price, 0) - Number(v.discount || 0)
  const today = todayKuwait()
  const hint = {
    receive: 'المستلم يصوّر الفاتورة والبضاعة، يطابق اللي وصل فعلاً، ويأكد الاستلام. البضاعة تدخل المخزون مباشرة.',
    review: 'المحاسب يراجع الأسعار والمرتجع والمجاني ويضغط "تمت المراجعة".',
    unpaid: 'فواتير تمت مراجعتها وباقي عليها مبلغ. الأقرب استحقاقاً فوق.',
  }[tab]

  return (
    <div>
      <div className="page-head"><div><h1>{tr('فواتير الموردين')}</h1><div className="sub">{money ? tr('استلام ← مراجعة المحاسب ← الدفع') : tr('استلام ← مراجعة المحاسب')}</div></div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {money && can('supplier_payments') && <button className="btn" onClick={() => setReceipt(true)}><Icon name="receipt" /> {tr('وصل دفع')}</button>}
          {canCreate && <button className="btn primary" onClick={() => setCreating(true)}><Icon name="camera" /> {tr('استلام بضاعة')}</button>}</div></div>
      {money && (counts.owed > 0 || counts.overdue > 0) && (can('supplier_payments') || can('approve_purchases')) && (
        <div className={counts.overdue ? 'warn' : 'notice'} style={{ marginBottom: 12 }}>
          {counts.overdue ? <Icon name="warn" /> : null}<span>{tr('علينا للموردين')} <strong className="num">{kwd(counts.owed)}</strong> {tr('د.ك')}</span>{counts.overdue ? <span>· {tr('{overdue} فاتورة فات موعد دفعها', { overdue: counts.overdue })}</span> : null}</div>)}
      <div className="chips" style={{ marginBottom: 8 }}>
        {TABS.filter(([k]) => money || k !== 'unpaid').map(([k, l]) => <button key={k} className={'chip' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>
          {tr(l)}{counts[k] ? <span className="badge" style={{ marginInlineStart: 6 }}>{counts[k]}</span> : null}</button>)}
      </div>
      {hint && <div className="sub" style={{ marginBottom: 12 }}>{tr(hint)}</div>}
      <div className="card list" style={{ padding: '4px 14px' }}>
        {pg.loading && rows.length === 0 && <div className="empty"><span className="spinner" /></div>}
        {!pg.loading && rows.length === 0 && <div className="empty">{tr('ما فيه فواتير هنا')}</div>}
        {rows.map((v) => {
          const stg = STAGE[invoiceStage(v)]
          const late = v.status === 'approved' && v.payment_status !== 'paid' && v.due_date && v.due_date < today
          return (
            <Link key={v.id} to={`/inventory/invoices/${v.id}`} className="list-item" style={{ textDecoration: 'none', color: 'inherit' }}>
              <span className="avatar"><Icon name="receipt" /></span>
              <span className="grow"><div style={{ fontWeight: 600 }}>{v.suppliers?.name || v.supplier_name_read || tr('مورد غير محدد')}</div>
                <div className="sub">{v.invoice_no ? `${tr('رقم {invoice_no}', { invoice_no: v.invoice_no })} · ` : ''}{fmtDate(v.invoice_date || v.created_at)} · {tr('{n} صنف', { n: (v.purchase_invoice_lines || []).length })}{v.employees?.full_name ? ` · ${v.employees.full_name}` : ''}
                  {money && v.status === 'approved' && v.due_date ? ` · ${tr('الاستحقاق {due_date}', { due_date: fmtDate(v.due_date) })}` : ''}</div></span>
              {money && <span className="num" style={{ fontWeight: 600 }}>{kwd(total(v))}
                {v.status === 'approved' && Number(v.paid_amount) > 0 && v.payment_status !== 'paid' && <div className="sub">{tr('باقي {v}', { v: kwd(total(v) - Number(v.paid_amount)) })}</div>}</span>}
              {v.status === 'approved' && money
                ? <span className={'pill ' + (late ? 'red' : PAY_STATUS[v.payment_status][0])}>{late ? tr('متأخرة') : tr(PAY_STATUS[v.payment_status][1])}</span>
                : <span className={'pill ' + stg[0]}>{v.status === 'failed' ? tr('ما انقرت') : tr(stg[1])}</span>}
            </Link>
          )
        })}
      </div>
      <Pager {...pg} />
      {receipt && <ReceiptSheet onClose={() => setReceipt(false)} onSaved={pg.reload} />}
      {creating && <NewInvoice onClose={() => { setCreating(false); if (params.get('new')) setParams({}) }} />}
    </div>
  )
}

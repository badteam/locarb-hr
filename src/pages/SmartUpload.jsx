import { useEffect, useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { supabase, errMsg, fmtDate, todayKuwait } from '../lib/supabase'
import { useAccess } from '../lib/access.jsx'
import { uploadAttachment, readFile, readError, copyFile, openFile, ACCEPT } from '../lib/ai'
import { startRead } from './inventory/Invoices.jsx'
import { splitPdf } from '../lib/pdfSplit'
import { ReceiptMatch, receiptFields } from './inventory/Receipts.jsx'
import { PermitForm } from '../components/PermitForm.jsx'
import { fileHash } from '../lib/receipts'
import ReviewSheet from '../components/ReviewSheet.jsx'
import Icon from '../components/Icon.jsx'

const CATS = {
  employee_document: 'مستند موظف', branch_document: 'رخصة / مستند فرع', supplier_invoice: 'فاتورة مورد', maintenance_invoice: 'فاتورة صيانة',
  government_receipt: 'إيصال / ورقة معاملة حكومية', supplier_document: 'ورقة مورد (رخصة / عقد)', supplier_payment_receipt: 'وصل دفع لمورد', work_permit: 'إذن عمل', medical_report: 'تقرير طبي', other: 'ورقة ثانية',
}
const fold = (s) => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim()
const ext = (p) => (p.endsWith('.pdf') ? 'pdf' : 'jpg')
const findType = (types, name) => types.find((t) => fold(t.name) === fold(name)) || types.find((t) => name && (fold(t.name).includes(fold(name)) || fold(name).includes(fold(t.name))))

function Card({ item, lk, onUpdate, onReview, saveAllTick }) {
  const { can, canMoney } = useAccess()
  const d = item.data || {}, m = item.match || {}
  const [cat, setCat] = useState(d.category || 'other')
  const [emp, setEmp] = useState(m.employee?.id || '')
  const [branch, setBranch] = useState(m.branch?.id || (cat === 'supplier_invoice' ? lk.kitchen : '') || '')
  const [sup, setSup] = useState(m.supplier?.id || '')
  const [maint, setMaint] = useState('')
  // «صيانة ثانية»: an item that is not on the list (e.g. a one-off grill repair) — typed by hand, saved as a one-off repair
  const [newName, setNewName] = useState('')
  const [maintBranch, setMaintBranch] = useState(m.branch?.id || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (cat === 'supplier_invoice' && !branch) setBranch(lk.kitchen || '') }, [cat, branch, lk.kitchen])

  const doc = async (scope) => {
    const types = lk.types.filter((t) => t.scope === scope)
    const type = findType(types, d.document_type)
    const sure = d.expiry_date && type && d.expiry_confident !== false && !(d.uncertain_fields || []).includes('expiry_date')
    const base = { document_type_id: type?.id || null, document_number: d.document_number || d.licence_no || d.civil_id || null, holder_name: d.holder_name || null,
      issue_date: d.issue_date || null, expiry_date: d.expiry_date || null, review_status: 'pending', ai_status: 'done', ai_data: d, extracted_text: item.text || null,
      review_fields: [!sure && 'expiry_date', !type && 'document_type'].filter(Boolean), remind_days_before: scope === 'branch' ? 60 : 30 }
    if (scope === 'branch') {
      const path = await copyFile('attachments', item.path, 'branch-docs', `${branch}/${crypto.randomUUID()}.${ext(item.path)}`)
      const { data, error } = await supabase.from('branch_documents').insert({ ...base, branch_id: branch, file_paths: [path] }).select('id').single()
      if (error) throw error
      return { kind: 'branch', id: data.id }
    }
    const path = await copyFile('attachments', item.path, 'employee-docs', `${emp}/${crypto.randomUUID()}-front.${ext(item.path)}`)
    const { data, error } = await supabase.from('employee_documents').insert({ ...base, employee_id: emp, front_image_path: path }).select('id').single()
    if (error) throw error
    return { kind: 'employee', id: data.id }
  }

  const go = async (auto) => {
    setBusy(true); setErr('')
    try {
      if (cat === 'employee_document') { if (!emp) throw new Error('اختار الموظف'); const r = await doc('employee'); onUpdate({ done: 'انحفظ في مستندات الموظف' }); if (!auto) onReview(r) }
      else if (cat === 'branch_document') { if (!branch) throw new Error('اختار الفرع'); const r = await doc('branch'); onUpdate({ done: 'انحفظ في تراخيص الفرع' }); if (!auto) onReview(r) }
      else if (cat === 'supplier_invoice') {
        if (!branch) throw new Error('اختار مين استلم البضاعة')
        const { data: inv, error } = await supabase.from('purchase_invoices').insert({ branch_id: branch, supplier_id: sup || null, status: 'draft' }).select().single()
        if (error) throw error
        const p = await copyFile('attachments', item.path, 'invoices', `${inv.id}/1-${Date.now()}.${ext(item.path)}`)
        await supabase.from('purchase_invoices').update({ image_paths: [p] }).eq('id', inv.id)
        startRead(inv.id) // the reading carries on by itself; the other papers stay here
        onUpdate({ done: 'انحفظت فاتورة المورد، وقاعد يقرا أصنافها', invoiceId: inv.id })
      } else if (cat === 'maintenance_invoice') {
        if (!maint) throw new Error('اختار بند الصيانة')
        let it = lk.maint.find((x) => x.id === maint)
        if (maint === 'new') {
          const name = newName.trim()
          if (!maintBranch) throw new Error('اختار الفرع')
          if (!name) throw new Error('اكتب وش الصيانة (مثلاً: صيانة جريل)')
          const br = lk.branches.find((x) => x.id === maintBranch)
          // reuse an item with the same name in that branch, so the history stays in one place
          const same = lk.maint.find((x) => x.branch_id === maintBranch && fold(x.name) === fold(name))
          if (same) it = same
          else {
            const { data: ni, error: e1 } = await supabase.from('maintenance_items').insert({ branch_id: maintBranch, name, interval_months: null }).select('id,name,branch_id').single()
            if (e1) throw e1
            it = { ...ni, branch_name: br?.name || '' }
          }
        }
        const p = await copyFile('attachments', item.path, 'branch-docs', `${it.branch_id}/maintenance/${crypto.randomUUID()}.${ext(item.path)}`)
        const { error } = await supabase.from('maintenance_logs').insert({ item_id: it.id, done_date: d.date || todayKuwait(), vendor: d.supplier_name || d.holder_name || null,
          cost: d.total != null ? Number(d.total) : null, notes: d.summary_ar || null, invoice_paths: [p] })
        if (error) throw error
        onUpdate({ done: `انسجلت الصيانة: ${it.name} · ${it.branch_name}` })
      } else if (cat === 'government_receipt') {
        const { data: tx, error } = await supabase.from('gov_transactions').insert({ title: d.document_type || 'معاملة', authority: d.authority || null, fees: Number(d.total) || 0,
          employee_id: emp || null, branch_id: emp ? null : branch || null, status: 'submitted' }).select().single()
        if (error) throw error
        await supabase.from('gov_transaction_files').insert({ tx_id: tx.id, path: item.path, file_name: item.name, ai_data: { ...d, doc_kind: 'receipt', fees: d.total, match: m } })
        onUpdate({ done: 'انفتحت معاملة جديدة في المعاملات الحكومية' })
      } else if (cat === 'supplier_document') {
        if (!sup) throw new Error('اختار المورد')
        const s = lk.suppliers.find((x) => x.id === sup)
        const { error } = await supabase.from('suppliers').update({ doc_paths: [...(s.doc_paths || []), item.path],
          ...(d.licence_no ? { licence_no: d.licence_no } : {}), ...(d.expiry_date ? { licence_expiry: d.expiry_date, last_alert_stage: null } : {}) }).eq('id', sup)
        if (error) throw error
        onUpdate({ done: `انحفظت مع المورد ${s.name}` })
      }
    } catch (e) { setErr(errMsg(e)) }
    setBusy(false)
  }

  // "save all": every paper whose place is already known (supplier invoices open their own page, so they stay manual)
  const ready = !!item.data && !item.done && ((cat === 'employee_document' && emp) || (cat === 'branch_document' && branch) || (cat === 'maintenance_invoice' && maint && (maint !== 'new' || (maintBranch && newName.trim()))) || (cat === 'supplier_invoice' && branch)
    || cat === 'government_receipt' || (cat === 'supplier_document' && sup))
  const seenTick = useRef(saveAllTick) // only a press made while this card is on screen
  useEffect(() => { if (saveAllTick !== seenTick.current) { seenTick.current = saveAllTick; if (ready && !busy) go(true) } }, [saveAllTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const needs = { employee_document: 'emp', branch_document: 'branch', supplier_invoice: 'branch+sup', maintenance_invoice: 'maint', government_receipt: 'emp|branch', supplier_document: 'sup' }[cat] || ''
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <span className="thumb"><Icon name="doc" /></span>
        <span className="grow"><div style={{ fontWeight: 600 }}>{item.name}</div><div className="sub">{item.pagesLabel && <span className="pill gray" style={{ marginInlineEnd: 6 }}>{item.pagesLabel}</span>}{d.summary_ar || (item.error ? '' : item.state || 'جاري القراءة…')}</div></span>
        {item.path && <button className="chip" style={{ minHeight: 30 }} onClick={() => openFile('attachments', item.path)}>فتح</button>}
      </div>
      {item.error && <div className="warn">{item.error}</div>}
      {item.done ? <div className="notice row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><span>✓ {item.done}</span>
        {item.invoiceId && <Link className="btn" style={{ minHeight: 34 }} to={`/inventory/invoices/${item.invoiceId}`}>افتح الفاتورة</Link>}</div> : item.data && (
        <>
          <div className="sub">{[d.document_type, d.document_number && `رقم ${d.document_number}`, d.holder_name, d.expiry_date && `ينتهي ${fmtDate(d.expiry_date)}`,
            d.total && canMoney && cat !== 'supplier_payment_receipt' ? `${Number(d.total).toFixed(3)} د.ك` : null, d.date && fmtDate(d.date)].filter(Boolean).join(' · ')}</div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
            <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="نوع الورقة">
              {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            {needs.includes('emp') && <select className="input" value={emp} onChange={(e) => setEmp(e.target.value)} aria-label="الموظف">
              <option value="">{needs === 'emp|branch' ? 'الموظف (إذا تخص موظف)' : 'اختار الموظف…'}</option>{lk.emps.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}</select>}
            {needs.includes('branch') && <select className="input" value={branch} onChange={(e) => setBranch(e.target.value)} aria-label="الفرع">
              <option value="">{cat === 'supplier_invoice' ? 'مين استلم البضاعة…' : 'اختار الفرع…'}</option>{lk.branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
            {needs.includes('sup') && <select className="input" value={sup} onChange={(e) => setSup(e.target.value)} aria-label="المورد">
              <option value="">{cat === 'supplier_invoice' ? 'المورد (يقراه النظام)' : 'اختار المورد…'}</option>{lk.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
            {needs === 'maint' && <select className="input" value={maint} onChange={(e) => setMaint(e.target.value)} aria-label="بند الصيانة">
              <option value="">اختار بند الصيانة…</option>{lk.maint.map((x) => <option key={x.id} value={x.id}>{x.branch_name} · {x.name}</option>)}
              <option value="new">+ صيانة ثانية (اكتبها بنفسك)</option></select>}
            {needs === 'maint' && maint === 'new' && <select className="input" value={maintBranch} onChange={(e) => setMaintBranch(e.target.value)} aria-label="الفرع">
              <option value="">اختار الفرع…</option>{lk.branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
            {needs === 'maint' && maint === 'new' && <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="وش الصيانة؟ مثلاً: صيانة جريل" aria-label="اسم الصيانة" />}
          </div>
          {m.employee && <div className="sub">لقى الموظف: {m.employee.name}{m.employee.by === 'civil_id' ? ' (بالرقم المدني)' : ' (بالاسم)'}</div>}
          {(m.branch_document || m.employee_document) && <div className="sub">عندك مستند بنفس الرقم أو النوع: {(m.branch_document || m.employee_document).type}</div>}
          {cat === 'medical_report' ? <div className="sub">التقرير الطبي يرفعه الموظف مع طلب الإجازة المرضية أو "كنت مريض"، عشان ينربط بطلبه.</div>
            : cat === 'other' ? <div className="sub">ما عرف وين يحطها. اختار النوع من القائمة لو تعرفه.</div>
            : cat === 'supplier_payment_receipt' ? <ReceiptMatch key={item.key} suppliers={lk.suppliers} first={receiptFields(d, m)} hash={item.hash}
                filePath={(s) => copyFile('attachments', item.path, 'invoices', `payments/${s}/${crypto.randomUUID()}.${ext(item.path)}`)} onSaved={(said) => onUpdate({ done: said })} />
            : cat === 'work_permit' ? (can('manage_payroll')
              ? <PermitForm employees={lk.emps} employeeId={m.employee?.id || ''} read={d} filePath={(e) => copyFile('attachments', item.path, 'payroll-docs', `${e}/${crypto.randomUUID()}.${ext(item.path)}`)} onSaved={(said) => onUpdate({ done: said, data: null })} />
              : <div className="sub">إذن العمل فيه راتب الموظف، فيحفظه صاحب صلاحية الرواتب.</div>)
            : <button className="btn primary" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={go}>{busy ? <span className="spinner" /> : <Icon name="check" />} احفظها هناك</button>}
          {err && <div className="error">{err}</div>}
        </>
      )}
    </div>
  )
}

export default function SmartUpload() {
  const { access, can, canMoney } = useAccess()
  // the list survives leaving the page (e.g. opening one invoice and coming back)
  const [items, setItems] = useState(() => {
    try { return (JSON.parse(sessionStorage.getItem('smart-upload') || '[]')).filter((x) => x.data || x.done || x.error) } catch { return [] }
  })
  useEffect(() => { try { sessionStorage.setItem('smart-upload', JSON.stringify(items.filter((x) => x.data?.category !== 'work_permit').slice(0, 60))) } catch { /* private mode */ } }, [items])
  const [lk, setLk] = useState(null)
  const [review, setReview] = useState(null)

  useEffect(() => {
    Promise.all([
      supabase.from('employees').select('id,full_name').eq('active', true).order('full_name'),
      supabase.from('branches').select('id,name,is_central_kitchen').eq('active', true).order('name'),
      supabase.from('suppliers').select('id,name,doc_paths').eq('active', true).order('name'),
      supabase.from('document_types').select('id,name,scope'),
      supabase.from('maintenance_status').select('id,name,branch_id,branch_name').eq('active', true).order('branch_name'),
    ]).then(([e, b, s, t, mt]) => setLk({ emps: e.data || [], branches: b.data || [], suppliers: s.data || [], types: t.data || [], maint: mt.data || [],
      kitchen: (b.data || []).find((x) => x.is_central_kitchen)?.id || '' }))
  }, [])

  const [saveAllTick, setSaveAllTick] = useState(0)
  const update = (key, patch) => setItems((l) => l.map((x) => (x.key === key ? { ...x, ...patch } : x)))
  // hash: of the file as it was picked (and the pages, when one PDF held several papers), so the same receipt is never filed twice
  const readOne = async (key, file, hash) => {
    try {
      update(key, { hash })
      const path = await uploadAttachment(file, access.employee.id)
      update(key, { path, state: 'جاري القراءة…' })
      const r = await readFile('classify', [path])
      update(key, r.ok ? { data: r.data, match: r.match || {}, text: r.text } : { error: readError(r) })
    } catch (e) { update(key, { error: errMsg(e) }) }
  }
  const add = async (files) => {
    for (const file of files) {
      const key = crypto.randomUUID()
      setItems((l) => [{ key, name: file.name, state: 'قاعد يرفع…' }, ...l])
      // a PDF with several pages may hold several papers: each one gets its own card
      let parts
      try { parts = await splitPdf(file, { kind: 'papers', employeeId: access.employee.id, onState: (t) => update(key, { state: t }) }) }
      catch (e) { update(key, { error: readError({ error: e.message }) || errMsg(e) }); continue }
      if (parts.length === 1) { await readOne(key, parts[0].file, await fileHash(file)); continue }
      const pieces = parts.map((p) => ({ key: crypto.randomUUID(), name: p.title || file.name, pagesLabel: p.from === p.to ? `صفحة ${p.from} من ${p.pages}` : `صفحات ${p.from}-${p.to} من ${p.pages}`, state: 'ينتظر دوره…', file: p.file, part: `${p.from}-${p.to}` }))
      setItems((l) => l.flatMap((x) => (x.key === key ? pieces.map(({ file: _f, part: _p, ...rest }) => rest) : [x])))
      for (const p of pieces) await readOne(p.key, p.file, await fileHash(file, p.part))
    }
  }
  const readyCount = items.filter((x) => x.data && !x.done).length
  const savedInvoices = items.filter((x) => x.invoiceId)

  return (
    <div style={{ maxWidth: 900 }}>
      <div className="page-head"><div><h1>رفع ذكي</h1><div className="sub">ارفع أي ورقة: بطاقة، رخصة، فاتورة، وصل دفع. النظام يعرف وش هي ولمين، وأنت تأكد وتحفظ.</div></div>
        {can('manage_inventory') && canMoney && <Link className="btn" to="/inventory/price-fill">فواتير قديمة للأسعار بس</Link>}</div>
      <label className="upload" style={{ height: 150, marginBottom: 16 }}>
        <input type="file" accept={ACCEPT} multiple onChange={(e) => { add([...e.target.files]); e.target.value = '' }} />
        <Icon name="camera" size={30} /><strong style={{ fontSize: 15, color: 'var(--ink)' }}>اختار صور أو ملفات PDF</strong><span>تقدر تختار أكثر من ملف مرة وحدة</span>
      </label>
      {!lk ? <div className="center sub"><span className="spinner" /></div> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {readyCount > 1 && <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <span className="sub">{readyCount} ورقة جاهزة. «احفظ الكل» يحفظ كل ورقة عرف مكانها (والفواتير تنفتح كل وحدة لحالها للمراجعة)، والباقي يبقى لك تختار.</span>
            <button className="btn primary" onClick={() => setSaveAllTick((n) => n + 1)}><Icon name="check" /> احفظ الكل</button></div>}
          {savedInvoices.length > 0 && <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <strong>الفواتير اللي انحفظت ({savedInvoices.length}) · افتحها وراجعها</strong>
              <button className="chip" onClick={() => setItems((l) => l.filter((x) => !x.done))}>امسح المحفوظ من القائمة</button></div>
            <div className="chips">{savedInvoices.map((x, n) => <Link key={x.key} className="chip" to={`/inventory/invoices/${x.invoiceId}`}>{n + 1}. {x.name}{x.pagesLabel ? ` · ${x.pagesLabel}` : ''}</Link>)}</div>
          </div>}
          {items.map((x) => <Card key={x.key + (x.data ? '1' : '0')} item={x} lk={lk} onUpdate={(p) => update(x.key, p)} onReview={setReview} saveAllTick={saveAllTick} />)}
        </div>)}
      {review && <ReviewSheet kind={review.kind} docId={review.id} onClose={() => setReview(null)} />}
    </div>
  )
}

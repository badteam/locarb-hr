import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { kwd, PAY_METHOD, invErr } from '../../lib/inv'
import { propose, fils, kd, fileHash } from '../../lib/receipts'
import { uploadAttachment, readFile, readError, copyFile, openFile, ACCEPT } from '../../lib/ai'
import { useAccess } from '../../lib/access.jsx'
import { useLang } from '../../lib/i18n.jsx'
import Icon from '../../components/Icon.jsx'

const SHOW = 8
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10)

// what the reader found -> the first values of the form. A number it was not sure of is left for the person to type.
export function receiptFields(d = {}, match = {}) {
  const unsure = d.uncertain_fields || []
  const foreign = d.currency && !/^(KWD|KD|د\.?ك)/i.test(String(d.currency).trim())
  return {
    supplier_id: match.supplier?.id || '', amount: !foreign && Number(d.total) > 0 && !unsure.includes('total') ? String(Number(d.total)) : '',
    paid_at: d.date && d.date <= today() && !unsure.includes('date') ? d.date : '', method: PAY_METHOD[d.payment_method] ? d.payment_method : 'transfer', reference: d.reference_no || '',
    payee_name: d.payee_name || '', foreign: foreign ? d.currency : '', state: d.payment_state || 'done', suspicious: String(d.suspicious_text || '').trim(), by: match.supplier?.by,
  }
}

// One receipt -> the payments or invoices it covers. Nothing is saved before the button.
// filePath(supplierId) puts the paper in its final place and returns the path.
export function ReceiptMatch({ suppliers, first, hash, filePath, onSaved, fixedSupplier }) {
  const { tr, fmtDate } = useLang()
  const { can } = useAccess()
  const [f, setF] = useState(first)
  const [found, setFound] = useState(null)
  const [ids, setIds] = useState([])          // recorded payments that get the paper
  const [parts, setParts] = useState({})      // invoice id -> amount typed
  const [account, setAccount] = useState(false)
  const [sure, setSure] = useState(false)
  const [all, setAll] = useState({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const allowed = can('supplier_payments')
  const placed = useRef({})

  const amount = Number(f.amount) || 0
  const key = [f.supplier_id, amount, f.paid_at, f.reference, tick].join('|')
  useEffect(() => {
    setFound(null); setSure(false); setErr('')
    if (!allowed || !f.supplier_id || !(amount > 0) || !f.paid_at) return undefined
    let live = true
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('receipt_lookup', { p_supplier: f.supplier_id, p_amount: amount, p_date: f.paid_at, p_reference: f.reference || null, p_hash: hash })
      if (!live) return
      if (error) { setErr(tr(invErr(error))); return }
      const plan = propose({ amount, date: f.paid_at, payments: data.payments, open: data.open })
      setFound({ ...data, plan })
      pick(plan.start === 'recorded' ? ['recorded', 0] : plan.start === 'choose' ? ['none'] : ['oldest'], plan)
    }, 350)
    return () => { live = false; clearTimeout(t) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const pick = ([what, n], plan = found.plan) => {
    setAccount(false)
    setIds(what === 'recorded' ? plan.recorded[n].ids : [])
    setParts(what === 'oldest' ? Object.fromEntries(Object.entries(plan.oldest.parts).map(([k, v]) => [k, String(kd(v))]))
      : what === 'exact' ? Object.fromEntries(plan.exact.map((id) => [id, String(kd(fils((found || {}).open?.find((v) => v.id === id)?.left)))])) : {})
  }

  const used = useMemo(() => {
    if (!found) return 0
    return found.payments.filter((p) => ids.includes(p.id)).reduce((s, p) => s + fils(p.amount), 0) + Object.values(parts).reduce((s, v) => s + fils(v), 0)
  }, [found, ids, parts])
  const rest = fils(amount) - used
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const toggleInv = (v) => {
    const next = { ...parts }
    if (v.id in next) delete next[v.id]; else next[v.id] = String(kd(Math.max(0, Math.min(fils(v.left), rest))))
    setParts(next)
  }
  const over = found ? found.open.filter((v) => v.id in parts && (fils(parts[v.id]) > fils(v.left) || fils(parts[v.id]) <= 0)) : []
  const failed = f.state === 'failed'
  const needSure = !!found?.similar?.length || f.state === 'pending'
  const count = Object.keys(parts).length
  const closing = found ? found.open.filter((v) => fils(parts[v.id]) === fils(v.left)).length : 0
  const ok = found && !found.duplicate && !failed && !over.length && (rest === 0 || (rest > 0 && account)) && used + (account ? rest : 0) > 0 && (!needSure || sure)

  const save = async () => {
    setBusy(true); setErr('')
    try {
      const path = (placed.current[f.supplier_id] ||= await filePath(f.supplier_id))
      const { data, error } = await supabase.rpc('receipt_save', { p: {
        supplier_id: f.supplier_id, amount, paid_at: f.paid_at, method: f.method, reference: f.reference, payee_name: f.payee_name, file_hash: hash, file_path: path,
        payment_ids: ids, allocations: Object.entries(parts).map(([invoice_id, v]) => ({ invoice_id, amount: kd(fils(v)) })), on_account: account && rest > 0 ? kd(rest) : 0, confirm_similar: sure } })
      if (error) throw error
      const news = data.split.filter((x) => x.new && x.invoice_id)
      const closed = news.filter((x) => Number(x.left) < 0.0005).length, partly = news.filter((x) => Number(x.left) >= 0.0005)
      const said = [ids.length && tr('انربط الوصل بـ {n} دفعة مسجلة', { n: ids.length }), closed && tr('تسكرت {n} فاتورة', { n: closed }),
        ...partly.map((x) => tr('فاتورة {no} باقي عليها {v}', { no: x.invoice_no || '—', v: kwd(x.left) })), account && rest > 0 && tr('{v} على حساب المورد', { v: kwd(kd(rest)) })].filter(Boolean).join(tr('، '))
      onSaved(said, data)
    } catch (e) { setErr(tr(invErr(e))); if (/split changed|already filed|looks like/.test(e?.message || '')) setTick((n) => n + 1) }
    setBusy(false)
  }

  if (!allowed) return <div className="warn">{tr('تسجيل الدفعات لصاحب صلاحية "دفعات الموردين".')}</div>
  const list = (rows, k) => (all[k] ? rows : rows.filter((x, i) => i < SHOW || ids.includes(x.id) || x.id in parts))
  const more = (rows, k) => rows.length > list(rows, k).length && <button type="button" className="chip" onClick={() => setAll({ ...all, [k]: true })}>{tr('اعرض الكل ({n})', { n: rows.length })}</button>
  const plan = found?.plan

  return (
    <div className="form" style={{ gap: 12 }}>
      {f.suspicious && <div className="warn"><Icon name="warn" /> {tr('الورقة فيها كلام موجّه للذكاء. راجع المبلغ والمورد بنفسك.')}</div>}
      {failed && <div className="error">{tr('الوصل يقول إن الدفعة ما تمت، فما ينحفظ. لو تمت، ارفع الوصل النهائي.')}</div>}
      {f.foreign && <div className="warn"><Icon name="warn" /> {tr('المبلغ في الوصل بعملة {c}. اكتب اللي انخصم بالدينار.', { c: f.foreign })}</div>}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        {!fixedSupplier && <div className="field" style={{ gridColumn: '1 / -1' }}><label htmlFor="rs">{tr('المورد')}</label>
          <select id="rs" className="input" value={f.supplier_id} onChange={set('supplier_id')}>
            <option value="">{tr('اختار المورد…')}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          {f.payee_name && <span className="sub">{tr('المستفيد في الوصل')}: <bdi>{f.payee_name}</bdi></span>}</div>}
        <div className="field"><label htmlFor="ra">{tr('المبلغ (د.ك)')}</label><input id="ra" className="input num" type="number" inputMode="decimal" step="0.001" min="0" value={f.amount} onChange={set('amount')} /></div>
        <div className="field"><label htmlFor="rd">{tr('تاريخ الدفع')}</label><input id="rd" className="input" type="date" max={today()} value={f.paid_at} onChange={set('paid_at')} /></div>
        <div className="field"><label htmlFor="rm">{tr('طريقة الدفع')}</label>
          <select id="rm" className="input" value={f.method} onChange={set('method')}>{Object.entries(PAY_METHOD).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select></div>
        <div className="field"><label htmlFor="rr">{tr('رقم العملية')}</label><input id="rr" className="input ltr" value={f.reference} onChange={set('reference')} /></div>
      </div>
      {(!f.supplier_id || !(amount > 0) || !f.paid_at) && <div className="sub">{tr('كمّل المورد والمبلغ والتاريخ عشان ندوّر فواتيره.')}</div>}
      {f.supplier_id && amount > 0 && f.paid_at && !found && !err && <div className="sub row"><span className="spinner" /> {tr('ندوّر الفواتير والدفعات…')}</div>}

      {found?.duplicate && <div className="error">{tr('الوصل هذا مرفوع من قبل')}: {found.duplicate.supplier} · {kwd(found.duplicate.amount)} · {fmtDate(found.duplicate.paid_at)}{found.duplicate.by ? ` · ${found.duplicate.by}` : ''}</div>}
      {found && !found.duplicate && !failed && <>
        {(plan.recorded.length > 0 || plan.exact || found.open.length > 0) && <div className="chips">
          {plan.recorded.map((o, i) => <button type="button" key={i} className={'chip' + (ids.length && ids.length === o.ids.length && o.ids.every((x) => ids.includes(x)) ? ' on' : '')} onClick={() => pick(['recorded', i])}>
            {o.n === 1 ? tr('دفعة مسجلة {d}', { d: fmtDate(found.payments.find((p) => p.id === o.ids[0]).paid_at) }) : tr('{n} دفعات مسجلة {d}', { n: o.n, d: fmtDate(found.payments.find((p) => p.id === o.ids[0]).paid_at) })}</button>)}
          {found.open.length > 0 && <button type="button" className="chip" onClick={() => pick(['oldest'])}>{tr('الأقدم أول')}</button>}
          {plan.exact && <button type="button" className="chip" onClick={() => pick(['exact'])}>{tr('{n} فواتير مجموعها بالضبط', { n: plan.exact.length })}</button>}
        </div>}
        {plan.recorded.length > 1 && !ids.length && !count && <div className="warn">{tr('المبلغ يطابق أكثر من دفعة مسجلة. اختار أي وحدة.')}</div>}
        {!ids.length && count > 0 && found.payments.length > 0 && <div className="warn"><Icon name="warn" /> {tr('فيه {n} دفعة مسجلة لهالمورد بدون وصل. إذا الوصل لوحدة منها، اختارها تحت بدل ما تنسجل مرتين.', { n: found.payments.length })}</div>}

        {found.open.length > 0 && <div className="card list" style={{ padding: '4px 12px' }}>
          <strong style={{ display: 'block', padding: '8px 0', fontSize: 15 }}>{tr('فواتير مفتوحة')}</strong>
          {list(found.open, 'open').map((v) => {
            const on = v.id in parts, part = fils(parts[v.id])
            return (
              <div key={v.id} className="list-item" style={{ flexWrap: 'wrap', gap: 8 }}>
                <label className="check grow" style={{ minWidth: 170, minHeight: 44, cursor: 'pointer' }}><input type="checkbox" checked={on} onChange={() => toggleInv(v)} />
                  <span>{v.invoice_no ? tr('رقم {no}', { no: v.invoice_no }) : tr('بدون رقم')}<div className="sub">{fmtDate(v.date)} · {tr('باقي {v}', { v: kwd(v.left) })}</div></span></label>
                {on && <span className="row" style={{ gap: 8 }}>
                  <span className={'pill ' + (part > fils(v.left) || part <= 0 ? 'red' : part === fils(v.left) ? 'ok' : 'amber')}>{part > fils(v.left) ? tr('أكثر من الباقي') : part <= 0 ? tr('اكتب المبلغ') : part === fils(v.left) ? tr('تتسكر') : tr('يبقى {v}', { v: kwd(kd(fils(v.left) - part)) })}</span>
                  <input className="input num" style={{ width: 110, height: 44 }} type="number" inputMode="decimal" step="0.001" min="0" value={parts[v.id]} onChange={(e) => setParts({ ...parts, [v.id]: e.target.value })} aria-label={tr('المبلغ (د.ك)')} /></span>}
              </div>)
          })}
          {more(found.open, 'open')}
        </div>}
        {found.payments.length > 0 && <details className="card" style={{ padding: '4px 12px' }} open={ids.length > 0 || plan.recorded.length > 0}>
          <summary style={{ padding: '10px 0', cursor: 'pointer', fontWeight: 600, fontSize: 15 }}>{tr('دفعات مسجلة بدون وصل')} ({found.payments.length})</summary>
          <div className="list">{list(found.payments, 'pay').map((p) => (
            <div key={p.id} className="list-item"><label className="check grow" style={{ minHeight: 44, cursor: 'pointer' }}>
              <input type="checkbox" checked={ids.includes(p.id)} onChange={() => setIds(ids.includes(p.id) ? ids.filter((x) => x !== p.id) : [...ids, p.id])} />
              <span>{p.invoice_no ? tr('رقم {no}', { no: p.invoice_no }) : p.invoice_id ? tr('بدون رقم') : tr('على الحساب')}<div className="sub">{tr(PAY_METHOD[p.method] || p.method)} · {fmtDate(p.paid_at)}</div></span></label>
              <span className="num" style={{ fontWeight: 600 }}>{kwd(p.amount)}</span></div>))}</div>
          {more(found.payments, 'pay')}
        </details>}
        {found.open.length === 0 && found.payments.length === 0 && <div className="notice">{tr('ما فيه فواتير مفتوحة لهالمورد.')}</div>}

        <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          {[['الوصل', kd(fils(amount))], ['الموزّع', kd(used)], ['الباقي', kd(rest)]].map(([l, v], i) => (
            <div key={l}><div className="sub">{tr(l)}</div><div><strong className="num" style={{ color: i === 2 ? (rest ? 'var(--red)' : 'var(--ok)') : undefined }}>{kwd(v)}</strong></div></div>))}
        </div>
        {rest > 0 && <label className="check"><input type="checkbox" checked={account} onChange={(e) => setAccount(e.target.checked)} /> {tr('حط الباقي {v} على حساب المورد', { v: kwd(kd(rest)) })}</label>}
        {rest < 0 && <div className="error">{tr('التوزيع أكثر من الوصل بـ {v}', { v: kwd(kd(-rest)) })}</div>}
        {found.similar.length > 0 && <div className="warn"><Icon name="warn" /> <span>{tr('فيه وصل يشبهه')}: {found.similar.slice(0, 2).map((x) => `${x.supplier} · ${kwd(x.amount)} · ${fmtDate(x.paid_at)}${x.reference ? ` · ${x.reference}` : ''}`).join(' | ')}</span></div>}
        {f.state === 'pending' && <div className="warn"><Icon name="warn" /> {tr('الوصل يقول إن التحويل للحين ما تم.')}</div>}
        {needSure && <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} /> {f.state === 'pending' ? tr('تأكدت إن الفلوس طلعت، وهذا وصل ثاني') : tr('تأكدت إنه وصل ثاني')}</label>}
      </>}
      {err && <div className="error">{err}</div>}
      {found && !found.duplicate && !failed && <button type="button" className="btn primary block" disabled={!ok || busy} onClick={save}>{busy ? <span className="spinner" /> : <Icon name="check" />}
        {count === 0 && ids.length > 0 && !account ? tr('اربط الوصل بالدفعات المسجلة') : closing > 0 ? tr('سجّل الدفعة وسكّر {n} فاتورة', { n: closing }) : tr('سجّل الدفعة')}</button>}
    </div>
  )
}

// "وصل دفع" from the suppliers' pages: pick the paper, it is read, then matched
export function ReceiptSheet({ supplierId, supplierName, onClose, onSaved }) {
  const { tr } = useLang()
  const { access } = useAccess()
  const [suppliers, setSuppliers] = useState([])
  const [st, setSt] = useState({ step: 'pick' })
  const [err, setErr] = useState('')
  useEffect(() => { supabase.from('suppliers').select('id,name').eq('active', true).order('name').then(({ data }) => setSuppliers(data || [])) }, [])
  const take = async (file) => {
    if (!file) return
    setErr(''); setSt({ step: 'read' })
    try {
      const [hash, path] = [await fileHash(file), await uploadAttachment(file, access.employee.id)]
      const r = await readFile('payment_receipt', [path])
      if (r.ok && r.data?.is_receipt === false) { setErr(tr('الورقة هذي مو وصل دفع. لو هي فاتورة، ارفعها من الفواتير.')); setSt({ step: 'pick' }); return }
      const first = receiptFields(r.ok ? r.data : {}, r.match || {})
      if (supplierId) first.supplier_id = supplierId
      const other = supplierId && r.match?.supplier && r.match.supplier.id !== supplierId ? r.match.supplier.name : ''
      setSt({ step: 'match', hash, path, first, other, note: r.ok ? '' : readError(r) })
    } catch (e) { setErr(tr(invErr(e))); setSt({ step: 'pick' }) }
  }
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && st.step !== 'read' && st.step !== 'match' && onClose()}>
      <div className="sheet form">
        <div className="sheet-head" style={{ marginBottom: 0 }}><div><h2 style={{ fontSize: 20 }}>{tr('وصل دفع')}</h2>{supplierName && <div className="sub">{supplierName}</div>}</div>
          <button type="button" className="icon-btn" aria-label={tr('إغلاق')} onClick={onClose}><Icon name="x" /></button></div>
        {err && <div className="error">{err}</div>}
        {st.step === 'pick' && <label className="upload" style={{ height: 130 }}><input type="file" accept={ACCEPT} onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }} />
          <Icon name="camera" size={28} /><strong style={{ fontSize: 15, color: 'var(--ink)' }}>{tr('صورة الوصل أو PDF')}</strong><span>{tr('تحويل بنكي أو رابط دفع')}</span></label>}
        {st.step === 'read' && <div className="empty"><span className="spinner" /><div>{tr('يقرا الوصل…')}</div></div>}
        {st.step === 'match' && <>
          {st.note && <div className="warn">{tr(st.note)}</div>}
          {st.other && <div className="warn"><Icon name="warn" /> {tr('الوصل مكتوب باسم {s}. تأكد إنه لهالمورد.', { s: st.other })}</div>}
          <button type="button" className="chip" style={{ alignSelf: 'flex-start' }} onClick={() => openFile('attachments', st.path)}>{tr('افتح الوصل')}</button>
          <ReceiptMatch suppliers={suppliers} first={st.first} hash={st.hash} fixedSupplier={!!supplierId}
            filePath={(sup) => copyFile('attachments', st.path, 'invoices', `payments/${sup}/${crypto.randomUUID()}.${st.path.endsWith('.pdf') ? 'pdf' : 'jpg'}`)}
            onSaved={(said) => { setSt({ step: 'done', said }); onSaved?.() }} /></>}
        {st.step === 'done' && <><div className="notice">✓ {st.said}</div><button className="btn primary block" onClick={onClose}>{tr('تمام')}</button></>}
      </div>
    </div>
  )
}

// owners: receipts of one supplier, with an undo for one filed by mistake
export function ReceiptList({ supplierId, stamp, onChanged }) {
  const { tr, fmtDate } = useLang()
  const { access } = useAccess()
  const [rows, setRows] = useState([])
  const [undo, setUndo] = useState(null)
  const [why, setWhy] = useState('')
  const [err, setErr] = useState('')
  const [n, setN] = useState(0)
  useEffect(() => { supabase.from('supplier_receipts').select('*').eq('supplier_id', supplierId).order('created_at', { ascending: false }).limit(50).then(({ data }) => setRows(data || [])) }, [supplierId, stamp, n])
  if (!access.is_owner || !rows.length) return null
  const go = async () => {
    const { error } = await supabase.rpc('receipt_void', { p_receipt: undo, p_reason: why })
    if (error) { setErr(tr(invErr(error))); return }
    setUndo(null); setWhy(''); setErr(''); setN(n + 1); onChanged?.()
  }
  return (
    <details className="card" style={{ padding: '4px 14px' }}><summary style={{ padding: '10px 0', cursor: 'pointer', fontWeight: 600 }}>{tr('الوصولات المرفوعة')} ({rows.length})</summary>
      <div className="list">{rows.map((r) => (
        <div key={r.id} className="list-item" style={{ flexWrap: 'wrap', opacity: r.voided_at ? 0.6 : 1 }}>
          <span className="grow">{fmtDate(r.paid_at)} · {tr(PAY_METHOD[r.method] || r.method)}<div className="sub">{r.voided_at ? tr('ملغي: {why}', { why: r.void_reason }) : tr('على {n} دفعة', { n: r.split.length })}{r.reference ? ` · ${r.reference}` : ''}</div></span>
          <span className="num" style={{ fontWeight: 600 }}>{kwd(r.amount)}</span>
          {!r.voided_at && undo !== r.id && <button className="chip" onClick={() => { setUndo(r.id); setErr('') }}>{tr('إلغاء الوصل')}</button>}
          {undo === r.id && <div className="form" style={{ width: '100%', gap: 8 }}>
            <div className="warn">{tr('الدفعات اللي سجلها هالوصل تنشال وفواتيرها تنفتح من جديد. الدفعات القديمة تبقى بدون وصل.')}</div>
            <input className="input" value={why} onChange={(e) => setWhy(e.target.value)} placeholder={tr('السبب')} aria-label={tr('السبب')} />
            {err && <div className="error">{err}</div>}
            <div className="row"><button className="btn danger" disabled={!why.trim()} onClick={go}>{tr('إلغاء الوصل')}</button><button className="btn" onClick={() => setUndo(null)}>{tr('رجوع')}</button></div></div>}
        </div>))}</div>
    </details>)
}

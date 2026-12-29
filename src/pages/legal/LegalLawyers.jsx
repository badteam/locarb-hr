import { useCallback, useEffect, useState } from 'react'
import { supabase, errMsg, fmtDate } from '../../lib/supabase'
import Icon from '../../components/Icon.jsx'
import { kd, daysTo, days } from '../../lib/legal'

const ta = { height: 'auto', padding: 12 }
const EMPTY = { name: '', office: '', phone: '', address: '', contract_start: '', contract_end: '', contract_amount: '', notes: '' }

// The lawyers' record (owners only): who they are, their contract dates, and every payment to them, entered by hand.
export default function LegalLawyers({ me, ro }) {
  const [list, setList] = useState(null)
  const [pays, setPays] = useState([])
  const [cases, setCases] = useState([])
  const [edit, setEdit] = useState(null)
  const [pay, setPay] = useState(null) // { lawyer_id, amount, paid_on, note, case_id }
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('legal_lawyers').select('*').order('name'),
      supabase.from('legal_payments').select('id,lawyer_id,case_id,amount,paid_on,note').not('lawyer_id', 'is', null).order('paid_on', { ascending: false, nullsFirst: false }),
      supabase.from('legal_cases').select('id,title,lawyer_id').order('created_at', { ascending: false }),
    ])
    if (a.error) setErr(errMsg(a.error))
    setList(a.data || []); setPays(b.data || []); setCases(c.data || [])
  }, [])
  useEffect(() => { load() }, [load])

  const saveLawyer = async () => {
    const p = { ...edit }
    for (const k of ['office', 'phone', 'address', 'contract_start', 'contract_end', 'notes']) if (p[k] === '') p[k] = null
    p.contract_amount = p.contract_amount === '' || p.contract_amount == null ? null : Number(p.contract_amount)
    const id = p.id; delete p.id; delete p.created_at; delete p.updated_at; delete p.created_by
    const q = id ? supabase.from('legal_lawyers').update(p).eq('id', id) : supabase.from('legal_lawyers').insert({ ...p, created_by: me })
    const { error } = await q
    if (error) return setErr(errMsg(error))
    setEdit(null); load()
  }
  const savePay = async () => {
    const { error } = await supabase.from('legal_payments').insert({
      lawyer_id: pay.lawyer_id, case_id: pay.case_id || null, amount: +pay.amount, paid_on: pay.paid_on || null, note: pay.note || null, created_by: me,
    })
    if (error) return setErr(errMsg(error))
    setPay(null); load()
  }

  if (list === null) return <div className="center"><div className="spinner" /></div>
  return (
    <div className="grid" style={{ gap: 12 }}>
      {err && <div className="error">{err}</div>}
      <div className="row"><span className="grow sub">بيانات المحامين وعقودهم والدفعات لهم. كله يدوي.</span>
        {!ro && <button type="button" className="chip" onClick={() => setEdit({ ...EMPTY })}><Icon name="plus" size={16} /> محامي</button>}</div>
      {list.length === 0 && <div className="empty">ما في محامين مسجلين لين الحين.</div>}
      {list.map((l) => {
        const mine = pays.filter((p) => p.lawyer_id === l.id)
        const paid = mine.reduce((a, p) => a + Number(p.amount || 0), 0)
        const left = daysTo(l.contract_end)
        const linked = cases.filter((c) => c.lawyer_id === l.id)
        return (
          <div key={l.id} className="card grid" style={{ gap: 8 }}>
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <b className="grow" style={{ fontSize: 17 }}>{l.name}</b>
              {left !== null && (left < 0 ? <span className="pill red">العقد خلص {fmtDate(l.contract_end)}</span>
                : left <= 30 ? <span className="pill amber">العقد يخلص بعد {days(left)}</span> : null)}
              {!ro && <button type="button" className="chip" onClick={() => setEdit({ ...EMPTY, ...Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v ?? ''])) })}><Icon name="gear" size={16} /> تعديل</button>}
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 8 }}>
              {[['المكتب', l.office], ['الهاتف', l.phone], ['العنوان', l.address], ['بداية العقد', l.contract_start && fmtDate(l.contract_start)],
                ['نهاية العقد', l.contract_end && fmtDate(l.contract_end)], ['قيمة العقد', l.contract_amount != null ? kd(l.contract_amount) : null],
                ['المدفوع', kd(paid)], ['الباقي', l.contract_amount != null ? kd(Number(l.contract_amount) - paid) : null]].filter(([, v]) => v).map(([k, v]) => (
                <div key={k}><div className="sub">{k}</div><div style={{ fontWeight: 500 }}>{k === 'الهاتف' ? <a href={`tel:${v}`} dir="ltr">{v}</a> : v}</div></div>
              ))}
            </div>
            {l.notes && <div className="sub" style={{ whiteSpace: 'pre-wrap' }}>{l.notes}</div>}
            {linked.length > 0 && <div className="sub">قضاياه: {linked.map((c) => c.title).join('، ')}</div>}
            <div className="row"><b className="grow">الدفعات ({mine.length})</b>
              {!ro && <button type="button" className="chip" onClick={() => setPay({ lawyer_id: l.id, amount: '', paid_on: '', note: '', case_id: '' })}><Icon name="plus" size={16} /> دفعة</button>}</div>
            {pay?.lawyer_id === l.id && (
              <div className="grid" style={{ gap: 8 }}>
                <div className="row"><input className="input" inputMode="decimal" placeholder="المبلغ د.ك" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
                  <input className="input" type="date" value={pay.paid_on} onChange={(e) => setPay({ ...pay, paid_on: e.target.value })} /></div>
                <select className="input" value={pay.case_id} onChange={(e) => setPay({ ...pay, case_id: e.target.value })}>
                  <option value="">ما تخص قضية معيّنة</option>{cases.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
                <input className="input" placeholder="ملاحظة" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
                <div className="row"><button type="button" className="btn primary" disabled={!(+pay.amount > 0)} onClick={savePay}>حفظ</button>
                  <button type="button" className="btn" onClick={() => setPay(null)}>إلغاء</button></div>
              </div>
            )}
            <div className="list">{mine.map((p) => (
              <div key={p.id} className="list-item"><span className="grow">{kd(p.amount)}
                <div className="sub">{[p.paid_on && fmtDate(p.paid_on), p.case_id && cases.find((c) => c.id === p.case_id)?.title, p.note].filter(Boolean).join(' · ')}</div></span>
                {!ro && <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} aria-label="حذف الدفعة" onClick={async () => {
                  if (!window.confirm(`تحذف دفعة ${kd(p.amount)}؟`)) return
                  const { error } = await supabase.from('legal_payments').delete().eq('id', p.id)
                  if (error) return setErr(errMsg(error))
                  load()
                }}><Icon name="trash" size={14} /></button>}</div>
            ))}</div>
          </div>
        )
      })}

      {edit && (
        <div className="overlay" onClick={() => setEdit(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head"><b>{edit.id ? 'تعديل المحامي' : 'محامي جديد'}</b><button type="button" className="icon-btn" onClick={() => setEdit(null)} aria-label="إغلاق"><Icon name="x" /></button></div>
            <div className="form">
              {[['name', 'الاسم'], ['office', 'المكتب'], ['phone', 'رقم الهاتف'], ['address', 'العنوان']].map(([k, l]) => (
                <div key={k} className="field"><label>{l}</label><input className="input" inputMode={k === 'phone' ? 'tel' : undefined} value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></div>))}
              <div className="row">
                <div className="field grow"><label>بداية العقد</label><input className="input" type="date" value={edit.contract_start} onChange={(e) => setEdit({ ...edit, contract_start: e.target.value })} /></div>
                <div className="field grow"><label>نهاية العقد</label><input className="input" type="date" value={edit.contract_end} onChange={(e) => setEdit({ ...edit, contract_end: e.target.value })} /></div>
              </div>
              <div className="field"><label>قيمة العقد (د.ك)</label><input className="input" inputMode="decimal" value={edit.contract_amount} onChange={(e) => setEdit({ ...edit, contract_amount: e.target.value })} /></div>
              <div className="field"><label>ملاحظات</label><textarea className="input" style={ta} rows={3} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></div>
              <button type="button" className="btn primary block" disabled={edit.name.trim().length < 2} onClick={saveLawyer}>حفظ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

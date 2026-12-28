import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase, errMsg, fmtDate } from '../../lib/supabase'
import Icon from '../../components/Icon.jsx'
import { SignatureImage } from '../../components/SignaturePad.jsx'
import EosCard, { loadBasis, settle } from '../../components/EosCard.jsx'
import { FORMS, defaults, legalChecks, buildForm } from '../../lib/legalForms'

const ta = { height: 'auto', padding: 12 }
const EMP_COLS = 'id,full_name,name_ar,name_en,job_title,nationality,civil_id,passport_no,hire_date,leave_balance,weekly_holidays'

// Forms library: pick a form, fill the boxes, check the legal minimums, print.
export default function LegalForms({ me }) {
  const [list, setList] = useState([])
  const [emps, setEmps] = useState([])
  const [company, setCompany] = useState(null)
  const [open, setOpen] = useState(null) // { id?, form_type, fields, employee_id }
  const [settings, setSettings] = useState(false)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('legal_forms').select('id,form_type,title,employee_id,status,updated_at,fields').order('updated_at', { ascending: false }).limit(50),
      supabase.from('employees').select(EMP_COLS).order('full_name'),
      supabase.from('legal_settings').select('*').eq('id', 1).maybeSingle(),
    ])
    if (a.error) setErr(errMsg(a.error))
    setList(a.data || []); setEmps(b.data || []); setCompany(c.data || {})
  }, [])
  useEffect(() => { load() }, [load])
  const name = (id) => emps.find((e) => e.id === id)?.full_name

  if (open) return <FormEditor form={open} emps={emps} company={company} me={me} onClose={() => { setOpen(null); load() }} />
  return (
    <div className="grid" style={{ gap: 12 }}>
      {err && <div className="error">{err}</div>}
      <div className="notice">كل نموذج مبني على قانون العمل الكويتي رقم 6 لسنة 2010، وهو نموذج يراجعه المحامي قبل أول استخدام رسمي. النظام يمنع أي شرط أقل من الحد الأدنى في القانون.</div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        {Object.entries(FORMS).map(([k, f]) => (
          <button key={k} type="button" className="card" style={{ textAlign: 'start', cursor: 'pointer', display: 'grid', gap: 4 }}
            onClick={() => setOpen({ form_type: k, fields: defaults(k) })}>
            <b>{f.title}</b><span className="sub">{f.hint}</span>
          </button>
        ))}
      </div>
      <div className="row"><b className="grow">بيانات الشركة اللي تطلع في النماذج</b><button type="button" className="chip" onClick={() => setSettings(true)}><Icon name="gear" size={16} /> تعديل</button></div>
      <div className="sub">{[company?.company_name_ar, company?.cr_number && `سجل ${company.cr_number}`, company?.signatory_name].filter(Boolean).join(' · ') || 'ما انكتبت لين الحين'}</div>
      {list.length > 0 && (
        <div className="card">
          <b>النماذج المحفوظة</b>
          <div className="list">{list.map((x) => (
            <button key={x.id} type="button" className="list-item" style={{ width: '100%', background: 'none', border: 0, cursor: 'pointer', textAlign: 'start' }}
              onClick={() => setOpen({ id: x.id, form_type: x.form_type, fields: { ...x.fields, employee_id: x.employee_id || x.fields?.employee_id } })}>
              <span className="pill gray">{FORMS[x.form_type]?.title}</span>
              <span className="grow">{name(x.employee_id) || x.fields?.candidate_name || x.title || '—'}<div className="sub">{fmtDate(x.updated_at)}</div></span>
              {x.status === 'final' && <span className="pill ok">نهائي</span>}
            </button>))}
          </div>
        </div>
      )}
      {settings && <CompanySheet c={company || {}} onClose={() => setSettings(false)} onSaved={() => { setSettings(false); load() }} />}
    </div>
  )
}

export function FormEditor({ form, emps, company, me, onClose, signature }) {
  const def = FORMS[form.form_type]
  // a settlement saved before the working existed keeps the amounts somebody typed in it
  const [f, setF] = useState(() => {
    const o = form.fields || {}
    if (!form.id || o.basis) return o
    return { ...o, typed: Object.fromEntries(def.fields.filter((x) => x[3]?.calc && o[x[0]]).map((x) => [x[0], true])) }
  })
  const [en, setEn] = useState(true)
  const [msg, setMsg] = useState('')
  const [id, setId] = useState(form.id || null)
  const emp = useMemo(() => emps.find((e) => e.id === f.employee_id), [emps, f.employee_id])
  // first time an employee is picked: fill job title and start date from HR
  const pick = (eid) => {
    const e = emps.find((x) => x.id === eid)
    setF((o) => ({ ...o, ...(hasEos && { basis: null, typed: {}, leave_days: '' }), employee_id: eid, job_title: o.job_title || e?.job_title || '', start_date: o.start_date || e?.hire_date || '' }))
  }
  // end of service: what the person typed over a worked-out figure stays (f.typed), the rest follows the working
  const type = form.form_type, hasEos = def.fields.some((x) => x[2] === 'eos')
  const readBasis = async (e, again) => {
    try {
      const basis = await loadBasis(e)
      setF((o) => (o.employee_id === e.id ? { ...o, basis, leave_days: !again && o.leave_days ? o.leave_days : String(Math.max(0, basis.leave)) } : o))
    } catch (x) { setMsg(errMsg(x)) }
  }
  useEffect(() => { if (hasEos && emp && !f.basis) readBasis(emp) }, [hasEos, emp, f.basis]) // eslint-disable-line react-hooks/exhaustive-deps
  const worked = hasEos ? settle(type, f) : null
  const full = { ...f }
  if (hasEos) for (const [k, , , x] of def.fields) if (x?.calc && !f.typed?.[k]) full[k] = worked?.ok ? worked[x.calc].toFixed(3) : ''
  const doc = buildForm(type, full, { company, employee: emp })
  const problems = legalChecks(type, full)
  const save = async (status) => {
    const row = { form_type: form.form_type, employee_id: f.employee_id || null, fields: full, status, title: def.title, created_by: me }
    const r = id ? await supabase.from('legal_forms').update(row).eq('id', id) : await supabase.from('legal_forms').insert(row).select('id').single()
    if (r.error) return setMsg(errMsg(r.error))
    if (!id && r.data) setId(r.data.id)
    setMsg('انحفظ')
  }
  return (
    <div className="grid" style={{ gap: 12 }}>
      <div className="row no-print"><button type="button" className="chip" onClick={onClose}>→ رجوع</button><b className="grow">{def.title}</b>
        <label className="row sub" style={{ gap: 6 }}><input type="checkbox" checked={en} onChange={(e) => setEn(e.target.checked)} /> مع الإنجليزي</label></div>
      <div className="grid legal-split" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', alignItems: 'start' }}>
        <div className="card form no-print">
          {def.fields.map(([k, label, type, extra]) => (type === 'eos'
            ? <EosCard key={k} type={form.form_type} f={f} onBasis={(basis) => setF((o) => ({ ...o, basis }))} onReload={() => emp && readBasis(emp, true)} />
            : <div key={k} className="field"><label htmlFor={`lf-${k}`}>{label}</label>
              {type === 'employee' ? (
                <select id={`lf-${k}`} className="input" value={f[k] || ''} onChange={(e) => pick(e.target.value)}><option value="">—</option>{emps.map((e) => <option key={e.id} value={e.id}>{e.full_name}</option>)}</select>
              ) : type === 'select' ? (
                <select id={`lf-${k}`} className="input" value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })}><option value="">—</option>{extra.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              ) : type === 'textarea' ? (
                <textarea id={`lf-${k}`} className="input" style={ta} rows={3} value={f[k] || ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
              ) : (
                <input id={`lf-${k}`} className="input" type={type === 'number' ? 'text' : type} inputMode={type === 'number' ? 'decimal' : undefined} value={full[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value, ...(extra?.calc && { typed: { ...f.typed, [k]: true } }) })} />
              )}
              {extra?.calc && f.typed?.[k] && worked?.ok && Number(f[k]) !== worked[extra.calc] && <div className="warn" style={{ marginTop: 6 }}><span className="grow">كتبت رقم غير المحسوب ({worked[extra.calc].toFixed(3)}).</span>
                <button type="button" className="chip" onClick={() => setF({ ...f, typed: { ...f.typed, [k]: false } })}>رجّع المحسوب</button></div>}
            </div>
          ))}
          {problems.length > 0 && <div className="error">{problems.map((p) => <div key={p}>• {p}</div>)}</div>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => save('draft')}>حفظ مسودة</button>
            <button type="button" className="btn primary" disabled={problems.length > 0} onClick={async () => { await save('final'); window.print() }}><Icon name="doc" /> حفظ وطباعة</button>
          </div>
          {msg && <div className="sub">{msg}</div>}
        </div>
        <FormDoc doc={doc} en={en} company={company} signature={signature} />
      </div>
    </div>
  )
}

export function FormDoc({ doc, en, company, signature }) {
  return (
    <div className="card legal-doc" dir="rtl" style={{ background: '#fff', color: '#111', fontSize: 14, lineHeight: 1.7 }}>
      <div className="row" style={{ justifyContent: 'space-between', borderBottom: '2px solid #1F6B45', paddingBottom: 8, marginBottom: 12 }}>
        <div><b>{company?.company_name_ar || ''}</b>{company?.cr_number ? <div style={{ fontSize: 12 }}>سجل تجاري {company.cr_number}</div> : null}</div>
        <img src="https://locarbkw.com/images/lor.png" alt="" style={{ height: 40 }} />
        <div dir="ltr" style={{ textAlign: 'left' }}><b>{company?.company_name_en || ''}</b></div>
      </div>
      <div style={{ textAlign: 'center', marginBottom: 12 }}><div style={{ fontSize: 20, fontWeight: 700 }}>{doc.heading[0]}</div>{en && <div dir="ltr" style={{ fontSize: 15 }}>{doc.heading[1]}</div>}</div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
        {[...(doc.parties || []), ...(doc.clauses || [])].map((c, i) => (
          <tr key={i} style={{ verticalAlign: 'top', borderBottom: '1px solid #eee' }}>
            <td style={{ padding: '6px 4px', width: en ? '50%' : '100%' }}>{c[0]}</td>
            {en && <td dir="ltr" style={{ padding: '6px 4px', textAlign: 'left', color: '#333' }}>{c[1]}</td>}
          </tr>))}
      </tbody></table>
      {doc.note && <div className="no-print warn" style={{ marginTop: 10 }}>{doc.note}</div>}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 32, gap: 24 }}>
        {(doc.sign || []).map((s, i) => (
          <div key={i} style={{ flex: 1, textAlign: 'center' }}>
            {i === 0 && signature ? <SignatureImage path={signature} height={50} /> : <div style={{ height: 50 }} />}
            <div style={{ borderTop: '1px solid #333', paddingTop: 4 }}>{s[0]}{en ? ` / ${s[1]}` : ''}</div>
            <div style={{ fontSize: 12, color: '#555' }}>التاريخ: ……</div>
          </div>))}
      </div>
      <div style={{ fontSize: 11, color: '#777', marginTop: 16 }}>نموذج داخلي مبني على القانون رقم 6 لسنة 2010، يراجعه محامي الشركة قبل الاستخدام الرسمي.</div>
    </div>
  )
}

function CompanySheet({ c, onClose, onSaved }) {
  const [f, setF] = useState({ company_name_ar: c.company_name_ar || '', company_name_en: c.company_name_en || '', cr_number: c.cr_number || '', address: c.address || '', signatory_name: c.signatory_name || '', signatory_title: c.signatory_title || '', phone: c.phone || '' })
  const [err, setErr] = useState('')
  const labels = { company_name_ar: 'اسم الشركة بالعربي (كما في السجل)', company_name_en: 'اسم الشركة بالإنجليزي', cr_number: 'رقم السجل التجاري', address: 'العنوان', signatory_name: 'اسم المفوّض بالتوقيع', signatory_title: 'صفته', phone: 'الهاتف' }
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><b>بيانات الشركة في النماذج</b><button type="button" className="icon-btn" onClick={onClose} aria-label="إغلاق"><Icon name="x" /></button></div>
        <div className="form">
          {Object.keys(labels).map((k) => <div key={k} className="field"><label htmlFor={`co-${k}`}>{labels[k]}</label><input id={`co-${k}`} className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}
          {err && <div className="error">{err}</div>}
          <button type="button" className="btn primary block" onClick={async () => {
            const { error } = await supabase.from('legal_settings').upsert({ id: 1, ...f, updated_at: new Date().toISOString() })
            if (error) return setErr(errMsg(error))
            onSaved()
          }}>حفظ</button>
        </div>
      </div>
    </div>
  )
}

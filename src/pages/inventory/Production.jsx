import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase, selectAll } from '../../lib/supabase'
import { kwd, qtyFmt, loadLookups, invErr } from '../../lib/inv'
import { useAccess, useMoney } from '../../lib/access.jsx'
import { useLang } from '../../lib/i18n.jsx'

// Internal production: a site (Jleeb, Sweets Department…) turns raw items into a finished item.
// The raw items leave the site's stock, the finished item enters stock at the computed cost,
// and branches can then order it from the central kitchen like any other item.
const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0 }
const round3 = (n) => Math.round(n * 1000) / 1000

function ItemSearch({ items, exclude = [], placeholder, onPick }) {
  const { tr, tn } = useLang()
  const [q, setQ] = useState('')
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return []
    return items.filter((i) => !exclude.includes(i.id) && ((i.name_ar || '').toLowerCase().includes(s) || (i.name_en || '').toLowerCase().includes(s))).slice(0, 8)
  }, [q, items, exclude])
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr(placeholder)} />
      {hits.length > 0 && <div className="chips">{hits.map((i) => (
        <button type="button" key={i.id} className="chip" onClick={() => { onPick(i); setQ('') }}>{tn(i.name_ar)}{i.unit ? ` · ${tn(i.unit)}` : ''}</button>
      ))}</div>}
      {q.trim() && !hits.length && <div className="sub">{tr('ما لقينا صنف بهالاسم')}</div>}
    </div>
  )
}

export default function Production() {
  const { access, can } = useAccess()
  const money = useMoney()
  const { tr, tn, fmtDate } = useLang()
  const manager = can('manage_inventory')
  const [lookups, setLookups] = useState(null)
  const [site, setSite] = useState('')
  const [items, setItems] = useState([])
  const [levels, setLevels] = useState({})
  const [formulas, setFormulas] = useState({})   // output item id -> { batch_qty, lines: [{item_id, qty}] }
  const [runs, setRuns] = useState([])
  const [output, setOutput] = useState(null)
  const [outQty, setOutQty] = useState('')
  const [lines, setLines] = useState([])         // [{item_id, qty}]
  const [saveRecipe, setSaveRecipe] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [short, setShort] = useState('')
  const [done, setDone] = useState(null)

  useEffect(() => {
    loadLookups().then((l) => {
      setLookups(l)
      const own = l.stockBranches.find((b) => b.id === access.employee.branch_id && !b.is_central_kitchen)
      setSite(own?.id || (manager ? l.stockBranches.find((b) => !b.is_central_kitchen)?.id : '') || '')
    })
    selectAll(() => supabase.from('inv_stock').select('id,name_ar,name_en,unit,avg_cost,active').eq('active', true).order('name_ar').order('id')).then((d) => setItems(d || []))
  }, [access.employee.branch_id, manager])

  const options = useMemo(() => {
    if (!lookups) return []
    return manager ? lookups.stockBranches : lookups.stockBranches.filter((b) => b.id === access.employee.branch_id)
  }, [lookups, manager, access.employee.branch_id])
  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items])

  const loadSite = useCallback(async () => {
    if (!site) return
    const [lv, fm, rn] = await Promise.all([
      selectAll(() => supabase.from('stock_levels').select('item_id,qty').eq('branch_id', site).order('item_id')).catch(() => []),
      supabase.from('prod_formulas').select('id,output_item_id,batch_qty,prod_formula_lines(item_id,qty)').eq('site_branch_id', site).eq('active', true),
      supabase.from('prod_runs').select('id,output_item_id,output_qty,expected_qty,unit_cost,input_cost,status,created_at,note,short_confirmed,prod_run_lines(item_id,qty)').eq('site_branch_id', site).order('created_at', { ascending: false }).limit(20),
    ])
    setLevels(Object.fromEntries((lv || []).map((x) => [x.item_id, Number(x.qty)])))
    setFormulas(Object.fromEntries((fm.data || []).map((f) => [f.output_item_id, { batch_qty: Number(f.batch_qty), lines: (f.prod_formula_lines || []).map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })) }])))
    setRuns(rn.data || [])
  }, [site])
  useEffect(() => { loadSite() }, [loadSite])

  const formula = output ? formulas[output.id] : null
  // fill the raw items from the saved recipe, scaled to the quantity that came out
  const fillFromFormula = (f, q) => {
    if (!f) return
    const k = num(q) > 0 ? num(q) / f.batch_qty : 1
    setLines(f.lines.map((l) => ({ item_id: l.item_id, qty: String(round3(l.qty * k)) })))
  }
  const pickOutput = (i) => {
    setOutput(i); setDone(null); setErr(''); setShort('')
    const f = formulas[i.id]
    if (f) { setOutQty(String(f.batch_qty)); fillFromFormula(f, f.batch_qty); setSaveRecipe(false) } else { setOutQty(''); setLines([]); setSaveRecipe(true) }
  }
  const setLine = (id, qty) => setLines((ls) => ls.map((l) => (l.item_id === id ? { ...l, qty } : l)))

  const cost = lines.reduce((s, l) => s + num(l.qty) * (Number(byId[l.item_id]?.avg_cost) || 0), 0)
  const unitCost = num(outQty) > 0 ? cost / num(outQty) : 0
  const missingCost = lines.filter((l) => num(l.qty) > 0 && !(Number(byId[l.item_id]?.avg_cost) > 0))
  const ready = output && num(outQty) > 0 && lines.some((l) => num(l.qty) > 0)

  const post = async (confirmShort = false) => {
    setBusy(true); setErr(''); setShort(''); setDone(null)
    const payload = lines.filter((l) => num(l.qty) > 0).map((l) => ({ item_id: l.item_id, qty: num(l.qty) }))
    if (saveRecipe) {
      const { error } = await supabase.rpc('save_prod_formula', { p_site: site, p_output: output.id, p_batch: num(outQty), p_lines: payload, p_note: null })
      if (error) { setBusy(false); setErr(tr(invErr(error))); return }
    }
    const { data, error } = await supabase.rpc('post_production', { p_site: site, p_output: output.id, p_output_qty: num(outQty), p_lines: payload, p_note: note || null, p_confirm_short: confirmShort })
    setBusy(false)
    if (error) {
      const m = error.message || ''
      if (m.startsWith('SHORT:')) { setShort(m.replace('SHORT:', '').trim()); return }
      setErr(tr(invErr(error))); return
    }
    setDone({ name: output.name_ar, qty: num(outQty), unit: output.unit, ...data })
    setOutput(null); setOutQty(''); setLines([]); setNote(''); setSaveRecipe(false)
    loadSite()
  }

  const reverse = async (r) => {
    if (!window.confirm(tr('إلغاء عملية التصنيع يرجّع الخام للرصيد ويشيل الناتج. متأكد؟'))) return
    setBusy(true); setErr('')
    const { error } = await supabase.rpc('reverse_production', { p_run: r.id, p_note: null })
    setBusy(false)
    if (error) { setErr(tr(invErr(error))); return }
    loadSite()
  }

  const siteName = tn(options.find((b) => b.id === site)?.name || '')
  return (
    <div style={{ display: 'grid', gap: 14, maxWidth: 760 }}>
      <div className="page-head">
        <div><h1>{tr('التصنيع الداخلي')}</h1><div className="sub">{money ? tr('سجّل اللي صنعته: الخام ينخصم من رصيدكم، والناتج ينضاف للمخزون بتكلفته وتقدر الفروع تطلبه.') : tr('سجّل اللي صنعته: الخام ينخصم من رصيدكم، والناتج ينضاف للمخزون وتقدر الفروع تطلبه.')}</div></div>
        {options.length > 1
          ? <select className="input" style={{ width: 'auto' }} value={site} onChange={(e) => { setSite(e.target.value); setOutput(null); setLines([]); setDone(null) }} aria-label={tr('مكان التصنيع')}>
              {options.map((b) => <option key={b.id} value={b.id}>{tn(b.name)}</option>)}
            </select>
          : <span className="pill gray">{siteName || tr('ما لك فرع')}</span>}
      </div>

      {done && <div className="notice">{tr('انسجل')}: {tn(done.name)} {qtyFmt(done.qty)} {tn(done.unit || '')}{money && <> · {tr('تكلفة الوحدة')} {kwd(done.unit_cost)}</>}</div>}
      {err && <div className="error">{err}</div>}

      {site && <div className="card form" style={{ gap: 10 }}>
        <strong>{tr('١. وش طلع معك؟')}</strong>
        {output
          ? <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="pill ok" style={{ fontSize: 14 }}>{tn(output.name_ar)}</span>
              <button type="button" className="btn" onClick={() => { setOutput(null); setLines([]) }}>{tr('غيّر')}</button>
            </div>
          : <ItemSearch items={items} placeholder="ابحث عن المنتج الجاهز (مثلاً شاورما دجاج متبلة)" onPick={pickOutput} />}
        {output && <>
          <div className="field"><label htmlFor="out-qty">{tr('الكمية الطالعة')} ({tn(output.unit || '')})</label>
            <input id="out-qty" className="input" inputMode="decimal" value={outQty} onChange={(e) => setOutQty(e.target.value)} onBlur={() => formula && fillFromFormula(formula, outQty)} />
          </div>
          {formula && <div className="sub">{tr('الخام تعبّى من الوصفة المحفوظة. عدّله لو صرفت غير كذا.')}</div>}
        </>}
      </div>}

      {output && <div className="card form" style={{ gap: 10 }}>
        <strong>{tr('٢. الخام اللي انصرف')}</strong>
        {lines.map((l) => {
          const it = byId[l.item_id] || {}
          const have = levels[l.item_id] ?? 0
          const over = num(l.qty) > have
          return (
            <div key={l.item_id} className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
              <div style={{ flex: '1 1 180px' }}>
                <div>{tn(it.name_ar)}</div>
                <div className={'sub' + (over ? ' error' : '')}>{tr('عندكم')} {qtyFmt(have)} {tn(it.unit || '')}{money ? (Number(it.avg_cost) > 0 ? ` · ${kwd(it.avg_cost)}` : ` · ${tr('بدون تكلفة')}`) : ''}</div>
              </div>
              <input className="input" style={{ width: 110 }} inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.item_id, e.target.value)} aria-label={tr('الكمية')} />
              <span className="sub">{tn(it.unit || '')}</span>
              <button type="button" className="btn" onClick={() => setLines((ls) => ls.filter((x) => x.item_id !== l.item_id))} aria-label={tr('شيل')}>✕</button>
            </div>
          )
        })}
        <ItemSearch items={items} exclude={[output.id, ...lines.map((l) => l.item_id)]} placeholder="أضف مادة خام (دجاج، بهارات…)" onPick={(i) => setLines((ls) => [...ls, { item_id: i.id, qty: '' }])} />
      </div>}

      {output && <div className="card form" style={{ gap: 8 }}>
        <strong>{money ? tr('٣. التكلفة') : tr('٣. الحفظ')}</strong>
        {money && <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          <div><div className="sub">{tr('تكلفة الخام')}</div><strong>{kwd(cost)}</strong></div>
          <div><div className="sub">{tr('تكلفة الوحدة')} ({tn(output.unit || '')})</div><strong>{kwd(unitCost)}</strong></div>
        </div>}
        {money && missingCost.length > 0 && <div className="sub">{tr('أصناف بدون تكلفة تنحسب صفر')}: {missingCost.map((l) => tn(byId[l.item_id]?.name_ar)).join('، ')}</div>}
        <label className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={saveRecipe} onChange={(e) => setSaveRecipe(e.target.checked)} />
          {formula ? tr('حدّث الوصفة بهالكميات') : tr('احفظها كوصفة لهالمنتج')}
        </label>
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr('ملاحظة (اختياري)')} />
        {short
          ? <div className="error" style={{ display: 'grid', gap: 8 }}>
              <div>{tr('الرصيد عندكم أقل من اللي كتبته')}: {short.replace(/^.*?:\s*/, '')}</div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn primary" disabled={busy} onClick={() => post(true)}>{tr('سجّل برضو')}</button>
                <button className="btn" onClick={() => setShort('')}>{tr('أعدّل الكميات')}</button>
              </div>
            </div>
          : <button className="btn primary" disabled={busy || !ready} onClick={() => post(false)}>{busy ? tr('لحظة…') : tr('سجّل التصنيع')}</button>}
      </div>}

      {site && <div className="card" style={{ display: 'grid', gap: 8 }}>
        <strong>{tr('آخر عمليات التصنيع')}</strong>
        {!runs.length && <div className="sub">{tr('ما فيه عمليات للحين')}</div>}
        {runs.map((r) => {
          const yieldPct = Number(r.expected_qty) > 0 ? Math.round((Number(r.output_qty) / Number(r.expected_qty)) * 100) : null
          return (
            <div key={r.id} className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid var(--line)', paddingBottom: 6, opacity: r.status === 'reversed' ? 0.55 : 1 }}>
              <div style={{ flex: '1 1 200px' }}>
                <div>{tn(byId[r.output_item_id]?.name_ar || '')} · {qtyFmt(r.output_qty)} {tn(byId[r.output_item_id]?.unit || '')}</div>
                <div className="sub">{fmtDate(r.created_at)}{money && <> · {tr('تكلفة الوحدة')} {kwd(r.unit_cost)}</>}{(r.prod_run_lines || []).length ? ` · ${(r.prod_run_lines || []).length} ${tr('مواد خام')}` : ''}</div>
              </div>
              {yieldPct !== null && <span className={'pill ' + (yieldPct < 90 ? 'amber' : 'ok')}>{tr('المردود')} {yieldPct}%</span>}
              {r.short_confirmed && <span className="pill amber">{tr('فوق الرصيد')}</span>}
              {r.status === 'reversed'
                ? <span className="pill gray">{tr('ملغية')}</span>
                : manager && <button className="btn" disabled={busy} onClick={() => reverse(r)}>{tr('إلغاء')}</button>}
            </div>
          )
        })}
      </div>}
    </div>
  )
}

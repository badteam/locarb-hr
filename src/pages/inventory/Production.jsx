import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase, selectAll } from '../../lib/supabase'
import { kwd, qtyFmt, loadLookups, invErr } from '../../lib/inv'
import { useAccess, useMoney } from '../../lib/access.jsx'
import { useLang } from '../../lib/i18n.jsx'

// Internal production: a site (Jleeb, Sweets Department…) turns raw items into finished items.
// One batch of raw can give several finished items (e.g. chicken shawarma + grilled chicken), each with its own quantity.
// The raw items leave the site's stock, the finished items enter stock at the computed cost
// (raw cost shared by quantity), and branches can then order them from the central kitchen like any other item.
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
  const [outs, setOuts] = useState([])           // [{item_id, qty}] finished items that came out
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
  // at a production unit (Joel, Sweets) the raw comes off Qurain's stock and the finished goods stay at the unit
  const siteRow = options.find((b) => b.id === site)
  const isUnit = !!siteRow?.production_unit
  const rawSrc = isUnit ? lookups?.kitchen?.id : site
  const rawName = isUnit ? tn(lookups?.kitchen?.name || '') : ''
  const [madeHere, setMadeHere] = useState([])   // item ids this unit makes (restaurants order them from here)

  const loadSite = useCallback(async () => {
    if (!site || !rawSrc) return
    const [lv, fm, rn, mh] = await Promise.all([
      selectAll(() => supabase.from('stock_levels').select('item_id,qty').eq('branch_id', rawSrc).order('item_id')).catch(() => []),
      supabase.from('prod_formulas').select('id,output_item_id,batch_qty,prod_formula_lines(item_id,qty)').eq('site_branch_id', site).eq('active', true),
      supabase.from('prod_runs').select('id,output_item_id,output_qty,expected_qty,unit_cost,input_cost,status,created_at,note,short_confirmed,prod_run_lines(item_id,qty),prod_run_outputs(item_id,qty)').eq('site_branch_id', site).order('created_at', { ascending: false }).limit(20),
      supabase.from('inv_items').select('id').eq('made_at', site),
    ])
    setMadeHere((mh.data || []).map((x) => x.id))
    setLevels(Object.fromEntries((lv || []).map((x) => [x.item_id, Number(x.qty)])))
    setFormulas(Object.fromEntries((fm.data || []).map((f) => [f.output_item_id, { batch_qty: Number(f.batch_qty), lines: (f.prod_formula_lines || []).map((l) => ({ item_id: l.item_id, qty: Number(l.qty) })) }])))
    setRuns(rn.data || [])
  }, [site, rawSrc])
  useEffect(() => { loadSite() }, [loadSite])
  const setMade = async (itemId, on) => {
    setErr('')
    const { error } = await supabase.rpc('set_item_made_at', { p_item: itemId, p_branch: on ? site : null })
    if (error) { setErr(tr(invErr(error))); return }
    setMadeHere((m) => (on ? [...m, itemId] : m.filter((x) => x !== itemId)))
  }

  const single = outs.length === 1
  const output = single ? byId[outs[0].item_id] : null
  const outQty = single ? outs[0].qty : ''
  const formula = output ? formulas[output.id] : null
  // fill the raw items from the saved recipe, scaled to the quantity that came out
  const fillFromFormula = (f, q) => {
    if (!f) return
    const k = num(q) > 0 ? num(q) / f.batch_qty : 1
    setLines(f.lines.map((l) => ({ item_id: l.item_id, qty: String(round3(l.qty * k)) })))
  }
  const pickOutput = (i) => {
    setDone(null); setErr(''); setShort('')
    if (outs.length === 0) {
      const f = formulas[i.id]
      if (f) { setOuts([{ item_id: i.id, qty: String(f.batch_qty) }]); fillFromFormula(f, f.batch_qty); setSaveRecipe(false) } else { setOuts([{ item_id: i.id, qty: '' }]); setLines([]); setSaveRecipe(true) }
    } else {
      setOuts((os) => [...os, { item_id: i.id, qty: '' }]); setSaveRecipe(false)
    }
  }
  const setOutQtyFor = (id, qty) => setOuts((os) => os.map((o) => (o.item_id === id ? { ...o, qty } : o)))
  const removeOut = (id) => setOuts((os) => { const n = os.filter((o) => o.item_id !== id); if (!n.length) setLines([]); return n })
  const setLine = (id, qty) => setLines((ls) => ls.map((l) => (l.item_id === id ? { ...l, qty } : l)))

  const cost = lines.reduce((s, l) => s + num(l.qty) * (Number(byId[l.item_id]?.avg_cost) || 0), 0)
  const outTotal = outs.reduce((s, o) => s + num(o.qty), 0)
  const unitCost = outTotal > 0 ? cost / outTotal : 0
  const missingCost = lines.filter((l) => num(l.qty) > 0 && !(Number(byId[l.item_id]?.avg_cost) > 0))
  const ready = outs.length > 0 && outs.every((o) => num(o.qty) > 0) && lines.some((l) => num(l.qty) > 0)
  // yield: judged on the main raw item (the biggest quantity), e.g. 1000 kg raw chicken
  const mainRaw = lines.filter((l) => num(l.qty) > 0).sort((a, b) => num(b.qty) - num(a.qty))[0]

  const post = async (confirmShort = false) => {
    setBusy(true); setErr(''); setShort(''); setDone(null)
    const payload = lines.filter((l) => num(l.qty) > 0).map((l) => ({ item_id: l.item_id, qty: num(l.qty) }))
    if (!single) {
      const { data, error } = await supabase.rpc('post_production_multi', { p_site: site, p_outputs: outs.map((o) => ({ item_id: o.item_id, qty: num(o.qty) })), p_lines: payload, p_note: note || null, p_confirm_short: confirmShort })
      setBusy(false)
      if (error) {
        const m = error.message || ''
        if (m.startsWith('SHORT:')) { setShort(m.replace('SHORT:', '').trim()); return }
        setErr(tr(invErr(error))); return
      }
      setDone({ list: outs.map((o) => ({ name: byId[o.item_id]?.name_ar, qty: num(o.qty), unit: byId[o.item_id]?.unit })), ...data })
      setOuts([]); setLines([]); setNote(''); setSaveRecipe(false)
      loadSite(); return
    }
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
    setDone({ list: [{ name: output.name_ar, qty: num(outQty), unit: output.unit }], ...data })
    setOuts([]); setLines([]); setNote(''); setSaveRecipe(false)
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
        <div><h1>{tr('التصنيع الداخلي')}</h1><div className="sub">{isUnit
          ? tr('سجّل اللي صنعته: الخام ينخصم من القرين مرة وحدة، والجاهز يبقى عندكم والمطاعم تطلبه منكم.')
          : money ? tr('سجّل اللي صنعته: الخام ينخصم من رصيدكم، والناتج ينضاف للمخزون بتكلفته وتقدر الفروع تطلبه.') : tr('سجّل اللي صنعته: الخام ينخصم من رصيدكم، والناتج ينضاف للمخزون وتقدر الفروع تطلبه.')}</div></div>
        {options.length > 1
          ? <select className="input" style={{ width: 'auto' }} value={site} onChange={(e) => { setSite(e.target.value); setOuts([]); setLines([]); setDone(null) }} aria-label={tr('مكان التصنيع')}>
              {options.map((b) => <option key={b.id} value={b.id}>{tn(b.name)}</option>)}
            </select>
          : <span className="pill gray">{siteName || tr('ما لك فرع')}</span>}
      </div>

      {done && <div className="notice">{tr('انسجل')}: {done.list.map((d) => `${tn(d.name)} ${qtyFmt(d.qty)} ${tn(d.unit || '')}`).join(' + ')}{done.raw_from && <> · {tr('الخام من')} {tn(done.raw_from)} · {tr('الجاهز في')} {tn(done.stored_at)}</>}{money && <> · {tr('تكلفة الوحدة')} {kwd(done.unit_cost)}</>}</div>}
      {err && <div className="error">{err}</div>}

      {site && <div className="card form" style={{ gap: 10 }}>
        <strong>{tr('١. وش طلع معك؟')}</strong>
        <div className="sub">{tr('تقدر تختار أكثر من صنف طالع من نفس الخام، وكل صنف تكتب كميته قدامه.')}</div>
        {outs.map((o) => {
          const it = byId[o.item_id] || {}
          return (
            <div key={o.item_id} className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'nowrap', borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
              <span className="pill ok" style={{ fontSize: 14, flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tn(it.name_ar)}</span>
              <input className="input" style={{ width: 100, flex: '0 0 100px' }} inputMode="decimal" value={o.qty} placeholder={tr('الكمية')}
                onChange={(e) => setOutQtyFor(o.item_id, e.target.value)} onBlur={() => single && formula && fillFromFormula(formula, o.qty)} aria-label={tr('الكمية الطالعة')} />
              <span className="sub" style={{ flex: '0 0 auto' }}>{tn(it.unit || '')}</span>
              <button type="button" className="btn" onClick={() => removeOut(o.item_id)} aria-label={tr('شيل')}>✕</button>
            </div>
          )
        })}
        <ItemSearch items={items} exclude={[...outs.map((o) => o.item_id), ...lines.map((l) => l.item_id)]} placeholder={outs.length ? 'أضف صنف طالع ثاني (مثلاً دجاج مشوي)' : 'ابحث عن المنتج الجاهز (مثلاً شاورما دجاج متبلة)'} onPick={pickOutput} />
        {single && formula && <div className="sub">{tr('الخام تعبّى من الوصفة المحفوظة. عدّله لو صرفت غير كذا.')}</div>}
      </div>}

      {outs.length > 0 && <div className="card form" style={{ gap: 10 }}>
        <strong>{tr('٢. الخام اللي انصرف')}</strong>
        {isUnit && <div className="sub">{tr('ينخصم من القرين وقت ما تسجّل. ما تطلبونه من القرين بطلب توريد.')}</div>}
        {lines.map((l) => {
          const it = byId[l.item_id] || {}
          const have = levels[l.item_id] ?? 0
          const over = num(l.qty) > have
          return (
            <div key={l.item_id} className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid var(--line)', paddingBottom: 8 }}>
              <div style={{ flex: '1 1 180px' }}>
                <div>{tn(it.name_ar)}</div>
                <div className={'sub' + (over ? ' error' : '')}>{isUnit ? `${tr('في')} ${rawName}` : tr('عندكم')} {qtyFmt(have)} {tn(it.unit || '')}{money ? (Number(it.avg_cost) > 0 ? ` · ${kwd(it.avg_cost)}` : ` · ${tr('بدون تكلفة')}`) : ''}</div>
              </div>
              <input className="input" style={{ width: 110 }} inputMode="decimal" value={l.qty} onChange={(e) => setLine(l.item_id, e.target.value)} aria-label={tr('الكمية')} />
              <span className="sub">{tn(it.unit || '')}</span>
              <button type="button" className="btn" onClick={() => setLines((ls) => ls.filter((x) => x.item_id !== l.item_id))} aria-label={tr('شيل')}>✕</button>
            </div>
          )
        })}
        <ItemSearch items={items} exclude={[...outs.map((o) => o.item_id), ...lines.map((l) => l.item_id)]} placeholder="أضف مادة خام (دجاج، بهارات…)" onPick={(i) => setLines((ls) => [...ls, { item_id: i.id, qty: '' }])} />
      </div>}

      {outs.length > 0 && <div className="card form" style={{ gap: 8 }}>
        <strong>{money ? tr('٣. المردود والتكلفة') : tr('٣. المردود والحفظ')}</strong>
        {mainRaw && outTotal > 0 && <div style={{ display: 'grid', gap: 4 }}>
          <div className="sub">{tr('من')} {qtyFmt(num(mainRaw.qty))} {tn(byId[mainRaw.item_id]?.unit || '')} {tn(byId[mainRaw.item_id]?.name_ar || '')}:</div>
          {outs.filter((o) => num(o.qty) > 0).map((o) => (
            <div key={o.item_id} className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
              <span>{tn(byId[o.item_id]?.name_ar || '')} {qtyFmt(num(o.qty))} {tn(byId[o.item_id]?.unit || '')}</span>
              <span className="sub">{tr('لكل ١ خام')}: {qtyFmt(round3(num(o.qty) / num(mainRaw.qty)))}</span>
            </div>
          ))}
          <div className="row" style={{ gap: 8, justifyContent: 'space-between' }}>
            <strong>{tr('المجموع')} {qtyFmt(round3(outTotal))}</strong>
            <span className={'pill ' + (outTotal / num(mainRaw.qty) < 0.6 ? 'amber' : 'ok')}>{tr('المردود')} {Math.round((outTotal / num(mainRaw.qty)) * 100)}%</span>
          </div>
        </div>}
        {money && <div className="row" style={{ gap: 16, flexWrap: 'wrap' }}>
          <div><div className="sub">{tr('تكلفة الخام')}</div><strong>{kwd(cost)}</strong></div>
          <div><div className="sub">{tr('تكلفة الوحدة')}{single ? ` (${tn(output?.unit || '')})` : ''}</div><strong>{kwd(unitCost)}</strong></div>
        </div>}
        {money && !single && <div className="sub">{tr('تكلفة الخام تتوزع على الأصناف الطالعة حسب الكمية.')}</div>}
        {money && missingCost.length > 0 && <div className="sub">{tr('أصناف بدون تكلفة تنحسب صفر')}: {missingCost.map((l) => tn(byId[l.item_id]?.name_ar)).join('، ')}</div>}
        {single && <label className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input type="checkbox" checked={saveRecipe} onChange={(e) => setSaveRecipe(e.target.checked)} />
          {formula ? tr('حدّث الوصفة بهالكميات') : tr('احفظها كوصفة لهالمنتج')}
        </label>}
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr('ملاحظة (اختياري)')} />
        {short
          ? <div className="error" style={{ display: 'grid', gap: 8 }}>
              <div>{short}</div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn primary" disabled={busy} onClick={() => post(true)}>{tr('سجّل برضو')}</button>
                <button className="btn" onClick={() => setShort('')}>{tr('أعدّل الكميات')}</button>
              </div>
            </div>
          : <button className="btn primary" disabled={busy || !ready} onClick={() => post(false)}>{busy ? tr('لحظة…') : tr('سجّل التصنيع')}</button>}
      </div>}

      {site && isUnit && <div className="card" style={{ display: 'grid', gap: 8 }}>
        <strong>{tr('اللي يطلع من هنا للمطاعم')}</strong>
        <div className="sub">{tr('المطاعم تطلب هالأصناف من')} {siteName} {tr('مو من القرين، و')}{siteName} {tr('يرسلها.')}</div>
        {!madeHere.length && <div className="sub">{tr('ما فيه أصناف للحين')}</div>}
        {madeHere.length > 0 && <div className="chips">{madeHere.map((id) => (
          <span key={id} className="chip">{tn(byId[id]?.name_ar || '')}{manager && <button type="button" className="btn" style={{ marginInlineStart: 6, padding: '0 6px' }} onClick={() => setMade(id, false)} aria-label={tr('شيل')}>✕</button>}</span>
        ))}</div>}
        {manager && <ItemSearch items={items} exclude={madeHere} placeholder="أضف صنف ينصنع هنا (مثلاً دجاج طاووق متبل)" onPick={(i) => setMade(i.id, true)} />}
      </div>}

      {site && <div className="card" style={{ display: 'grid', gap: 8 }}>
        <strong>{tr('آخر عمليات التصنيع')}</strong>
        {!runs.length && <div className="sub">{tr('ما فيه عمليات للحين')}</div>}
        {runs.map((r) => {
          const multi = (r.prod_run_outputs || []).length > 0
          const rawMax = Math.max(0, ...(r.prod_run_lines || []).map((l) => Number(l.qty)))
          const yieldPct = multi ? (rawMax > 0 ? Math.round((Number(r.output_qty) / rawMax) * 100) : null)
            : Number(r.expected_qty) > 0 ? Math.round((Number(r.output_qty) / Number(r.expected_qty)) * 100) : null
          return (
            <div key={r.id} className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap', borderBottom: '1px solid var(--line)', paddingBottom: 6, opacity: r.status === 'reversed' ? 0.55 : 1 }}>
              <div style={{ flex: '1 1 200px' }}>
                <div>{multi
                  ? r.prod_run_outputs.map((o) => `${tn(byId[o.item_id]?.name_ar || '')} ${qtyFmt(o.qty)}`).join(' + ')
                  : `${tn(byId[r.output_item_id]?.name_ar || '')} · ${qtyFmt(r.output_qty)} ${tn(byId[r.output_item_id]?.unit || '')}`}</div>
                <div className="sub">{fmtDate(r.created_at)}{money && <> · {tr('تكلفة الوحدة')} {kwd(r.unit_cost)}</>}{(r.prod_run_lines || []).length ? ` · ${(r.prod_run_lines || []).length} ${tr('مواد خام')}` : ''}</div>
              </div>
              {yieldPct !== null && <span className={'pill ' + (yieldPct < (multi ? 60 : 90) ? 'amber' : 'ok')}>{tr('المردود')} {yieldPct}%</span>}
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

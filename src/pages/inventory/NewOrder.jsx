import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, selectAll } from '../../lib/supabase'
import { useAccess } from '../../lib/access.jsx'
import { useLang } from '../../lib/i18n.jsx'
import { qtyFmt, loadLookups, invErr, itemNames, branchPieces, toPieces } from '../../lib/inv'
import Icon from '../../components/Icon.jsx'
import ProductImage from '../../components/ProductImage.jsx'
import VoiceOrder from '../../components/VoiceOrder.jsx'
import { qtySuspect, QtyWarn, KgHint } from '../../components/QtyCheck.jsx'
import Missing from '../../components/Missing.jsx'

const num = (v) => (v === '' || v == null ? null : Number(v))

function Stepper({ value, onChange, label, tr }) {
  const v = value === '' || value == null ? '' : value
  const step = (d) => onChange(String(Math.max(0, (Number(v) || 0) + d)))
  return (
    <div className="stepper">
      <button type="button" onClick={() => step(-1)} aria-label={tr('نقّص')}>−</button>
      <input className="num" inputMode="decimal" value={v} placeholder="0" onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ''))} aria-label={label} />
      <button type="button" onClick={() => step(1)} aria-label={tr('زيد')}>+</button>
    </div>
  )
}

export default function NewOrder() {
  const nav = useNavigate()
  const { access, can } = useAccess()
  const { tr, tn, lang } = useLang()
  const [lookups, setLookups] = useState(null)
  const [branch, setBranch] = useState('')
  const [allItems, setItems] = useState([])
  const [allow, setAllow] = useState({})       // item_id -> [branch ids] for items limited to some branches
  const [favs, setFavs] = useState({})        // item_id -> par_qty
  const [stock, setStock] = useState({})      // branch stock item_id -> qty
  const [lines, setLines] = useState({})      // item_id -> { on_hand, qty, touched }
  const [tab, setTab] = useState('fav')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [editFav, setEditFav] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [draftAt, setDraftAt] = useState(null)   // last time the draft was saved on the server
  const [voice, setVoice] = useState(false)
  const draftReady = useRef(false)              // don't save over the draft before it has been loaded

  const anyBranch = access.is_owner || access.branch_scope === 'all' || can('approve_branch_requests') || can('manage_inventory')

  useEffect(() => {
    loadLookups().then((l) => {
      setLookups(l)
      const own = l.branches.find((b) => b.id === access.employee.branch_id && !b.is_central_kitchen)
      setBranch(own?.id || (anyBranch ? l.branches.find((b) => !b.is_central_kitchen)?.id : '') || '')
    })
    // kitchen rules per item: 'hidden' never shows to branches, 'paused' shows but cannot be ordered for now
    Promise.all([
      selectAll(() => supabase.from('inv_stock').select('id,name_ar,name_en,unit,unit_pieces,unit_grams,branch_by_piece,category_id,category,active').eq('active', true).order('name_ar').order('id')),
      selectAll(() => supabase.from('inv_items').select('id,branch_order,branch_order_note').neq('branch_order', 'open').order('id')).catch(() => []),
      selectAll(() => supabase.from('inv_item_branch_access').select('item_id,branch_id').order('item_id').order('branch_id')).catch(() => []),
      // items made at a production unit (Joel, Sweets) are ordered from that unit, not from Qurain
      selectAll(() => supabase.from('inv_items').select('id,made_at').not('made_at', 'is', null).order('id')).catch(() => []),
    ]).then(([data, rules, acc, made]) => {
      const mk = Object.fromEntries((made || []).map((x) => [x.id, x.made_at]))
      const a = {}
      for (const x of acc || []) (a[x.item_id] = a[x.item_id] || []).push(x.branch_id)
      setAllow(a)
      const m = Object.fromEntries((rules || []).map((x) => [x.id, x]))
      setItems((data || []).filter((i) => m[i.id]?.branch_order !== 'hidden').map((i) => ({ ...(m[i.id] ? { ...i, paused: true, pause_note: m[i.id].branch_order_note } : i), made_at: mk[i.id] || null })))
    })
  }, [access.employee.branch_id, anyBranch])

  const loadBranch = useCallback(() => {
    if (!branch) return
    supabase.from('branch_favorites').select('item_id,par_qty').eq('branch_id', branch).then(({ data }) => {
      const f = Object.fromEntries((data || []).map((x) => [x.item_id, x.par_qty]))
      setFavs(f)
      if (!(data || []).length) setTab('all')
    })
    selectAll(() => supabase.from('stock_levels').select('item_id,qty').eq('branch_id', branch).order('item_id')).catch(() => []).then((data) => setStock(Object.fromEntries((data || []).map((x) => [x.item_id, x.qty]))))
  }, [branch])
  // the order is a draft saved on the server while typing: leaving the page, a locked phone or another phone keeps it
  const localKey = `order-draft-${branch}`
  useEffect(() => {
    draftReady.current = false; setLines({}); setNote(''); setDraftAt(null); loadBranch()
    if (!branch) return
    supabase.from('branch_order_drafts').select('lines,note,updated_at').eq('branch_id', branch).maybeSingle().then(({ data }) => {
      let local = null
      try { local = JSON.parse(localStorage.getItem(`order-draft-${branch}`) || 'null') } catch { /* private mode */ }
      const pickLocal = local && (!data || new Date(local.at) > new Date(data.updated_at))
      const d = pickLocal ? { lines: local.lines, note: local.note } : data
      if (d?.lines) setLines(d.lines)
      if (d?.note) setNote(d.note)
      if (data && !pickLocal) setDraftAt(data.updated_at)
      draftReady.current = true
    })
  }, [loadBranch, branch])
  const compact = useCallback(() => Object.fromEntries(Object.entries(lines).filter(([, l]) => Number(l.qty) > 0 || (l.on_hand !== '' && l.on_hand != null))), [lines])
  const saveDraft = useCallback(async () => {
    if (!draftReady.current || !branch) return
    const data = compact()
    try { localStorage.setItem(localKey, JSON.stringify({ lines: data, note, at: new Date().toISOString() })) } catch { /* private mode */ }
    const { data: at, error } = await supabase.rpc('save_order_draft', { p_branch: branch, p_lines: data, p_note: note || null })
    if (!error) { setDraftAt(at); try { localStorage.removeItem(localKey) } catch { /* ignore */ } }
  }, [branch, compact, note, localKey])
  useEffect(() => { const t = setTimeout(saveDraft, 1200); return () => clearTimeout(t) }, [saveDraft])
  useEffect(() => {
    const flush = () => { if (document.visibilityState === 'hidden') saveDraft() }
    document.addEventListener('visibilitychange', flush)
    return () => document.removeEventListener('visibilitychange', flush)
  }, [saveDraft])
  const clearDraft = async () => {
    if (!window.confirm(tr('تمسح كل اللي اخترته وتبدأ من جديد؟'))) return
    setLines({}); setNote('')
    await supabase.rpc('save_order_draft', { p_branch: branch, p_lines: {}, p_note: null }); setDraftAt(null)
  }
  const addVoice = (picked) => {
    setLines((ls) => {
      const n = { ...ls }
      for (const p of picked) { const cur = n[p.item_id] || {}; n[p.item_id] = { ...cur, qty: String(Math.round(((Number(cur.qty) || 0) + Number(p.qty)) * 1000) / 1000), touched: true } }
      return n
    })
    setVoice(false)
  }

  // items limited to some branches (e.g. raw protein for Jleeb and Qurain) only show to those branches
  const items = useMemo(() => allItems.filter((i) => !allow[i.id] || allow[i.id].includes(branch)), [allItems, allow, branch])
  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items])
  // same order as the kitchen shelves: meat together, vegetables together … (category order, then name)
  const catOrder = useMemo(() => Object.fromEntries((lookups?.categories || []).map((c, n) => [c.id, c.sort_order ?? 1000 + n])), [lookups])
  const byCat = useCallback((a, b) => (catOrder[a.category_id] ?? 9999) - (catOrder[b.category_id] ?? 9999) || a.name_ar.localeCompare(b.name_ar), [catOrder])
  const favList = useMemo(() => Object.keys(favs).map((id) => byId[id]).filter(Boolean).sort(byCat), [favs, byId, byCat])
  const allList = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s && !cat) return []
    return items.filter((i) => (!cat || i.category_id === cat) && (!s || i.name_ar.toLowerCase().includes(s) || (i.name_en || '').toLowerCase().includes(s))).sort(byCat).slice(0, 80)
  }, [items, q, cat, byCat])

  const setLine = (id, patch) => setLines((ls) => {
    const cur = ls[id] || {}
    const next = { ...cur, ...patch }
    // counted what's on hand and has a normal quantity: suggest the difference
    // carton drinks: the branch counts pieces; stock is kept in cartons
    const pk = branchPieces(byId[id], false)
    if ('on_hand_p' in patch) next.on_hand = patch.on_hand_p === '' ? '' : String(Math.round(Number(patch.on_hand_p) / pk * 1000) / 1000)
    if (('on_hand' in patch || 'on_hand_p' in patch) && !cur.touched && favs[id] != null && num(next.on_hand) != null) {
      next.qty = String(Math.max(0, Math.round((Number(favs[id]) - Number(next.on_hand)) * 1000) / 1000))
    }
    if ('qty' in patch) { next.touched = true; next.qty_ok = false }
    if ('on_hand' in patch || 'on_hand_p' in patch) next.on_ok = false
    return { ...ls, [id]: next }
  })

  const toggleFav = async (id) => {
    if (id in favs) {
      const { error } = await supabase.from('branch_favorites').delete().eq('branch_id', branch).eq('item_id', id)
      if (!error) setFavs((f) => { const n = { ...f }; delete n[id]; return n })
    } else {
      const { error } = await supabase.from('branch_favorites').insert({ branch_id: branch, item_id: id })
      if (!error) setFavs((f) => ({ ...f, [id]: null })); else setErr(tr(invErr(error)))
    }
  }
  const setPar = (id, v) => setFavs((f) => ({ ...f, [id]: v }))
  const savePar = async (id) => {
    await supabase.from('branch_favorites').update({ par_qty: num(favs[id]) }).eq('branch_id', branch).eq('item_id', id)
  }

  const chosen = Object.entries(lines).filter(([id, l]) => byId[id] && (Number(l.qty) > 0 || num(l.on_hand) != null))
    .sort(([a], [b]) => byCat(byId[a], byId[b]))
  const blocked = chosen.filter(([id, l]) => byId[id]?.paused && Number(l.qty) > 0)
  const ordered = chosen.filter(([id, l]) => Number(l.qty) > 0 && !byId[id]?.paused)
  // grams typed into a kilo box: "on hand" against the book stock, the order against the usual / stock
  const onRef = (id) => Number(stock[id]) || 0
  const qtyRef = (id, l) => Math.max(Number(favs[id]) || 0, Number(stock[id]) || 0, Number(l.on_hand) || 0)
  const onBad = (id, l) => num(l.on_hand) != null && qtySuspect(l.on_hand, onRef(id))
  const qtyBad = (id, l) => Number(l.qty) > 0 && qtySuspect(l.qty, qtyRef(id, l))
  const unconfirmed = chosen.filter(([id, l]) => (onBad(id, l) && !l.on_ok) || (qtyBad(id, l) && !l.qty_ok)).length

  const submit = async () => {
    if (unconfirmed) { setConfirm(false); setErr(tr('فيه {n} رقم كبير وايد. صلّحه أو أكّد إنه صحيح قبل الإرسال.', { n: unconfirmed })); return }
    setBusy(true); setErr('')
    const payload = chosen.map(([item_id, l]) => ({ item_id, qty: byId[item_id]?.paused ? 0 : Number(l.qty) || 0, on_hand: num(l.on_hand), ...(onBad(item_id, l) ? { confirmed_large: true } : {}) }))
    const { data, error } = await supabase.rpc('submit_branch_request', { p_branch: branch, p_lines: payload, p_note: note || null })
    setBusy(false)
    if (error) { setErr(tr(invErr(error))); setConfirm(false) } else {
      draftReady.current = false
      try { localStorage.removeItem(localKey) } catch { /* ignore */ }
      nav(`/inventory/orders/${data}`, { replace: true })
    }
  }

  if (!lookups) return <div className="center sub" style={{ minHeight: 300 }}><span className="spinner" /></div>

  // plain render function (not a component) so inputs keep focus while typing
  const renderRow = (i) => {
    const l = lines[i.id] || {}
    const isFav = i.id in favs
    const par = favs[i.id]
    const cur = stock[i.id]
    return (
      <div className="order-row" key={i.id}>
        <div className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <button type="button" className={'star' + (isFav ? ' on' : '')} onClick={() => toggleFav(i.id)} aria-label={isFav ? tr('شيل من المفضلة') : tr('أضف للمفضلة')} aria-pressed={isFav}>★</button>
          <ProductImage itemId={i.id} size={48} />
          <div className="grow">
            <div style={{ fontWeight: 600 }}>{itemNames(i, lang)[0]}</div>
            {itemNames(i, lang)[1] && <div className="cell-sub">{itemNames(i, lang)[1]}</div>}
            {i.made_at && i.made_at !== branch && <div className="pill gray" style={{ fontSize: 12, marginTop: 2 }}>{tr('من')} {tn(lookups?.branches?.find((b) => b.id === i.made_at)?.name || '')}</div>}
            {i.paused && <div className="pill amber" style={{ fontSize: 12, marginTop: 2 }}>⏸ {tr('موقوف مؤقتاً من المطبخ')}{i.pause_note ? ` · ${i.pause_note}` : ''}</div>}
            <div className="cell-sub">{tn(i.unit || '')}{par != null && Number(par) > 0 ? ` · ${tr('العادي عندكم {n}', { n: qtyFmt(par) })}` : ''}{cur != null ? ` · ${tr('آخر رصيد {n}', { n: branchPieces(i, false) ? `${qtyFmt(toPieces(cur, branchPieces(i, false)))} ${tr('حبة')}` : qtyFmt(cur) })}` : ''}</div>
          </div>
        </div>
        {editFav && isFav ? (
          <div className="row" style={{ gap: 8 }}>
            <label className="sub grow" htmlFor={`par-${i.id}`}>{tr('الكمية العادية اللي لازم تكون عندكم')}</label>
            <input id={`par-${i.id}`} className="input num" style={{ width: 110, height: 42 }} inputMode="decimal" value={par ?? ''} placeholder="—"
              onChange={(e) => setPar(i.id, e.target.value.replace(/[^\d.]/g, ''))} onBlur={() => savePar(i.id)} />
          </div>
        ) : (
          <div className="order-inputs">
            <div className="field"><span className="lbl" style={{ fontSize: 12 }}>{tr('عندكم الحين')}</span>
              {branchPieces(i, false) ? (<>
                <input className="input num" style={{ height: 44 }} inputMode="decimal" placeholder={tr('حبة')} value={l.on_hand_p ?? ''}
                  onChange={(e) => setLine(i.id, { on_hand_p: e.target.value.replace(/[^\d.]/g, '') })} aria-label={`${tr('عندكم الحين')} (${tr('حبة')}): ${itemNames(i, lang)[0]}`} />
                <span className="cell-sub" style={{ marginTop: 2 }}>{tr('بالحبة')}</span>
              </>) : (
              <><input className="input num" style={{ height: 44 }} inputMode="decimal" placeholder="—" value={l.on_hand ?? ''}
                onChange={(e) => setLine(i.id, { on_hand: e.target.value.replace(/[^\d.]/g, '') })} aria-label={`${tr('عندكم الحين')}: ${itemNames(i, lang)[0]}`} />
                <KgHint item={i} tr={tr} /></>)}</div>
            <div className="field"><span className="lbl" style={{ fontSize: 12 }}>{tr('تطلبون')}</span>
              {i.paused ? <div className="sub" style={{ padding: '10px 0' }}>{Number(l.qty) > 0
                ? <button type="button" className="btn" style={{ minHeight: 36 }} onClick={() => setLine(i.id, { qty: '' })}>{tr('شيله من الطلب')}</button> : tr('ما ينفع ينطلب الحين')}</div>
                : <Stepper tr={tr} value={l.qty} onChange={(v) => setLine(i.id, { qty: v })} label={`${tr('تطلبون')}: ${itemNames(i, lang)[0]}`} />}</div>
          </div>
        )}
        {!editFav && onBad(i.id, l) && <QtyWarn tr={tr} item={branchPieces(i, false) ? {} : i} unit={tn(i.unit || '')} value={l.on_hand} expected={onRef(i.id)} confirmed={l.on_ok}
          onFix={(v) => setLine(i.id, { on_hand: v })} onConfirm={(ok) => setLines((ls) => ({ ...ls, [i.id]: { ...ls[i.id], on_ok: ok } }))} />}
        {!editFav && qtyBad(i.id, l) && <QtyWarn tr={tr} item={i} unit={tn(i.unit || '')} value={l.qty} expected={qtyRef(i.id, l)} confirmed={l.qty_ok}
          onFix={(v) => setLine(i.id, { qty: v })} onConfirm={(ok) => setLines((ls) => ({ ...ls, [i.id]: { ...ls[i.id], qty_ok: ok } }))} />}
      </div>
    )
  }

  const branchName = tn(lookups.branches.find((b) => b.id === branch)?.name)
  return (
    <div style={{ paddingBottom: 90 }}>
      <div className="page-head">
        <div><h1>{tr('طلب توريد')}</h1><div className="sub">{tr('اكتب الموجود عندكم والكمية اللي تحتاجونها')}</div></div>
        {anyBranch ? (
          <select className="input" style={{ width: 'auto' }} value={branch} onChange={(e) => setBranch(e.target.value)} aria-label={tr('الفرع')}>
            {lookups.branches.filter((b) => !b.is_central_kitchen).map((b) => <option key={b.id} value={b.id}>{tn(b.name)}</option>)}
          </select>
        ) : <span className="pill gray" style={{ fontSize: 14, padding: '6px 12px' }}>{tn(branchName) || tr('ما لك فرع')}</span>}
      </div>
      {!branch && <div className="error">{tr('حسابك ما هو مربوط بفرع. كلم الإدارة يحددون فرعك.')}</div>}

      <div className="seg" style={{ maxWidth: 420 }}>
        <a href="#fav" className={tab === 'fav' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('fav') }}>★ {tr('المفضلة')} ({favList.length})</a>
        <a href="#all" className={tab === 'all' ? 'on' : ''} onClick={(e) => { e.preventDefault(); setTab('all') }}><Icon name="search" size={16} /> {tr('كل الأصناف')}</a>
      </div>
      {err && <div className="error" style={{ marginBottom: 12 }}>{err}</div>}
      {branch && <button className="btn block" style={{ marginBottom: 12, minHeight: 52, fontSize: 16 }} onClick={() => setVoice(true)}>🎤 {tr('اطلب بالصوت')}</button>}

      {tab === 'fav' && (
        <>
          {favList.length > 0 && <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <span className="sub">{editFav ? tr('حط الكمية العادية لكل صنف، والنظام يقترح الطلب لحاله') : tr('اضغط ★ عشان تشيل صنف من القائمة')}</span>
            <button className="btn" style={{ minHeight: 38 }} onClick={() => setEditFav(!editFav)}>{editFav ? tr('تم') : tr('تعديل الكميات العادية')}</button></div>}
          {favList.length === 0 ? (
            <div className="card empty">{tr('القائمة المفضلة فاضية.')}<br />{tr('روح لـ "كل الأصناف"، دوّر على الصنف، واضغط ★ جنبه. المرة الجاية بتلقاه هنا على طول.')}</div>
          ) : <div className="order-list">{favList.map(renderRow)}</div>}
        </>
      )}

      {tab === 'all' && (
        <>
          <div className="toolbar">
            <div className="search"><Icon name="search" size={18} /><input className="input" placeholder={tr('دوّر على صنف')} value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
            <select className="input" style={{ width: 'auto', flex: '0 1 220px' }} value={cat} onChange={(e) => setCat(e.target.value)} aria-label={tr('التصنيف')}>
              <option value="">{tr('اختار تصنيف')}</option>
              {lookups.categories.map((c) => <option key={c.id} value={c.id}>{tn(c.name)}</option>)}
            </select>
          </div>
          {allList.length === 0 ? <div className="card empty">{q || cat ? tr('ما لقينا شي') : tr('اكتب اسم الصنف أو اختار تصنيف')}</div>
            : <div className="order-list">{allList.map(renderRow)}</div>}
        </>
      )}

      <div className="order-bar">
        <div className="grow">{tr('{n} صنف في الطلب', { n: ordered.length })}{chosen.length > ordered.length ? <span className="sub"> · {tr('{n} انجرد بس', { n: chosen.length - ordered.length })}</span> : null}
          {chosen.length > 0 && <div className="sub" style={{ fontSize: 12 }}>{draftAt ? `✓ ${tr('المسودة محفوظة')} ${new Date(draftAt).toLocaleTimeString(lang === 'ar' ? 'ar-KW' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}` : tr('يحفظ المسودة…')}
            {' · '}<button type="button" className="linkish" style={{ background: 'none', border: 0, padding: 0, color: 'var(--red)', cursor: 'pointer', fontSize: 12 }} onClick={clearDraft}>{tr('امسح وابدأ من جديد')}</button></div>}</div>
        {unconfirmed > 0 && <span className="sub" style={{ color: 'var(--amber)', fontWeight: 600 }}>{tr('{n} رقم يحتاج تأكيد', { n: unconfirmed })}</span>}
        {blocked.length > 0 && <span className="sub" style={{ color: 'var(--amber)', fontWeight: 600 }}>{tr('{n} صنف موقوف مؤقتاً وما بينطلب', { n: blocked.length })}</span>}
        <Missing items={[[!branch, 'اختار الفرع'], [!ordered.length, 'اكتب كمية صنف واحد على الأقل']]} />
        <button className="btn primary" disabled={!ordered.length || !branch || unconfirmed > 0} onClick={() => setConfirm(true)}>{tr('راجع وأرسل')}</button>
      </div>

      {voice && <VoiceOrder items={items.filter((i) => !i.paused)} favs={favs} onAdd={addVoice} onClose={() => setVoice(false)} />}
      {confirm && (
        <div className="overlay" onClick={(e) => e.target === e.currentTarget && !busy && setConfirm(false)}>
          <div className="sheet form">
            <div className="sheet-head"><h2 style={{ fontSize: 20 }}>{tr('طلب {b}', { b: tn(branchName) })}</h2>
              <button type="button" className="icon-btn" aria-label={tr('إغلاق')} onClick={() => setConfirm(false)}><Icon name="x" /></button></div>
            <div className="card list" style={{ padding: '2px 12px' }}>
              {ordered.map(([id, l], k) => <div key={id}>
                {(k === 0 || byId[ordered[k - 1][0]]?.category_id !== byId[id]?.category_id) && <div className="sub" style={{ fontWeight: 700, padding: '8px 0 2px' }}>{tn(byId[id]?.category) || tr('بدون تصنيف')}</div>}
                <div className="list-item"><span className="grow">{itemNames(byId[id], lang)[0]}</span>
                <span className="num" style={{ fontWeight: 600 }}>{qtyFmt(l.qty)}</span><span className="sub">{tn(byId[id]?.unit || '')}</span></div></div>)}
            </div>
            <div className="field"><label htmlFor="nt">{tr('ملاحظة للمطبخ (اختياري)')}</label><input id="nt" className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <button className="btn primary block" disabled={busy} onClick={submit}>{busy ? <span className="spinner" /> : null} {tr('أرسل الطلب للمطبخ')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

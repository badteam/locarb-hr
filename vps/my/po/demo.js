'use strict';
/* Test copy: the same functions as supabase/pending/20261224_purchase_orders.sql, run inside the page.
   Suppliers and items come from demo-data.json, or from the live system when the page hands over a source (src, read only).
   Orders stay in this browser; nothing here is written to a server. Change one side and change the other: both must give the same answers. */
window.poDemo = async function (src) {
  const data = src ? { suppliers: await src.suppliers() } : await (await fetch('demo-data.json')).json();
  const roles = [{ k: 'owner', t: 'المالك' }, { k: 'writer', t: 'كاتب الطلب' }, { k: 'approver', t: 'المعتمد' }];
  const KEY = src ? 'po-trial-1' : 'po-demo-2', N = v => Number(v) || 0, r4 = x => Math.round(x * 1e4) / 1e4, r3 = x => Math.round(x * 1e3) / 1e3;
  const nameOf = k => roles.find(r => r.k === k)?.t || '';
  const now = () => new Date().toISOString(), today = () => new Date(Date.now() + 108e5).toISOString().slice(0, 10);
  const id = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
  const fail = t => { throw new Error(t); };
  let db;
  const fresh = () => ({ role: 'owner', seq: 0, orders: [], invoices: [], agreed: [],
    settings: { creators: ['writer'], approvers: ['approver'], owner_limit: 1000, rise_pct: 0, fresh_rise_pct: 10, cover_days: 7, company_ar: 'شركة لوكارب فود للتجهيزات الغذائية', company_en: 'LOCARB FOOD CO FOR CATERING', deliver_ar: 'مخزن القرين الرئيسي', deliver_en: 'Qurain main store', phone: null } });
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* private mode: lives until the page closes */ } };
  const can = p => db.role === 'owner' || (p === 'create' ? db.settings.creators.includes(db.role) : p === 'approve' ? db.settings.approvers.includes(db.role) : db.settings.creators.concat(db.settings.approvers).includes(db.role));
  const need = p => can(p) || fail('ما عندك صلاحية');
  const find = i => db.orders.find(o => o.id === i) || fail('الطلب مو موجود');
  const log = (o, kind, note) => o.events.push({ at: now(), kind, note: note || null, who: nameOf(db.role) });
  const sup = i => data.suppliers.find(s => s.id === i);

  function catalog(sid) {
    return (sup(sid)?.items || []).map(x => {
      const i = { ...x }, a = db.agreed.filter(g => g.s === sid && g.i === i.id && (!g.till || g.till >= today())).pop();
      const okd = db.orders.filter(o => o.supplier_id === sid && ['approved', 'sent', 'partial', 'received', 'closed'].includes(o.status) && o.decided_at).sort((p, q) => q.decided_at.localeCompare(p.decided_at)).map(o => o.lines.find(l => l.id === i.id)).find(Boolean);
      const oo = db.orders.filter(o => o.supplier_id === sid && ['pending', 'approved', 'sent'].includes(o.status)).reduce((s, o) => s + N(o.lines.find(l => l.id === i.id)?.qty), 0);
      if (oo) i.oo = r3(oo);
      if (a) Object.assign(i, { p: r4(a.price), src: 'agreed', at: a.at, till: a.till, base: r4(a.price), baseSrc: 'agreed' });
      else if (okd) Object.assign(i, { base: r4(okd.price), baseSrc: 'order' });
      return i;
    });
  }
  function match(o) {
    const inv = db.invoices.filter(v => v.po === o.id), lines = {}, extra = [];
    for (const v of inv) for (const l of v.lines) {
      if (!o.lines.some(x => x.id === l.id)) { extra.push({ name: l.name, qty: l.inv, price: l.price }); continue; }
      const m = lines[l.id] ||= { inv: 0, got: 0, v: 0 }; m.inv = r3(m.inv + l.inv); m.got = r3(m.got + l.got); m.v += l.inv * l.price; if (m.inv) m.price = r4(m.v / m.inv);
    }
    for (const k in lines) delete lines[k].v;
    return { invoices: inv.map(v => ({ id: v.id, no: v.no, at: v.at, total: v.total, received: true, status: 'review' })), lines, extra };
  }
  function refresh(o) {
    if (!['approved', 'sent', 'partial', 'received'].includes(o.status)) return;
    const m = match(o).lines, got = o.lines.filter(l => N(m[l.id]?.got) > 0).length, short = o.lines.filter(l => N(m[l.id]?.got) < l.qty * 0.995).length;
    const st = !got ? (o.sent_at ? 'sent' : 'approved') : short ? 'partial' : 'received';
    if (st !== o.status) { o.status = st; log(o, st); }
  }
  const F = {
    po_home() { need('view');
      return { me: { id: db.role, name: nameOf(db.role), owner: db.role === 'owner', create: can('create'), approve: can('approve') }, settings: db.settings,
        orders: [...db.orders].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(o => ({ id: o.id, no: o.no, status: o.status, supplier: o.supplier, supplier_id: o.supplier_id, total: o.total, reasons: o.reasons, needed_by: o.needed_by, created_by: o.created_by, created_at: o.created_at, submitted_at: o.submitted_at, sent_at: o.sent_at, who: nameOf(o.created_by), n: o.lines.length })),
        suppliers: data.suppliers.map(({ items, ...s }) => ({ ...s, n: items ? items.length : s.n })) }; },
    po_items({ p_supplier }) { if (!can('create') && !can('approve')) fail('ما عندك صلاحية'); return catalog(p_supplier); },
    po_get({ p_id }) { need('view'); const o = find(p_id), c = o.status === 'pending' ? catalog(o.supplier_id) : [];
      return { order: { ...o, lines: undefined, events: undefined, who: nameOf(o.created_by), decider: nameOf(o.decided_by) }, contacts: [], phone: null, email: null, match: match(o), candidates: [], events: o.events,
        lines: o.lines.map(l => { const i = c.find(x => x.id === l.id); return i?.cp ? { ...l, cs: i.cs, cp: i.cp } : l; }) }; },
    po_save({ p }) {
      if (!can('create')) fail('ما عندك صلاحية تكتب طلب');
      const s = db.settings, u = sup(p.supplier_id) || fail('المورد هذا موقوف أو قسم داخلي'); let o;
      if (p.id) { o = find(p.id); if (!['draft', 'returned'].includes(o.status)) fail('الطلب انرسل للموافقة وما ينفع يتعدل'); }
      const cat = catalog(p.supplier_id), lines = [], why = new Set(); let total = 0;
      for (const x of p.lines) {
        if (!(N(x.qty) > 0)) continue;
        const c = cat.find(i => i.id === x.id) || fail('فيه صنف مو من أصناف هالمورد'), price = r4(x.price != null ? N(x.price) : N(c.p));
        const lim = c.fresh && c.baseSrc !== 'agreed' ? s.fresh_rise_pct : s.rise_pct, rise = c.base != null && price > c.base * (1 + lim / 100) + 0.0005;
        lines.push({ id: c.id, ar: c.ar, en: c.en, sn: c.sn, qty: N(x.qty), u: c.u, iu: c.iu, f: c.f, price, ref: c.base, refSrc: c.baseSrc, rise }); total += N(x.qty) * price;
        if (rise) why.add('rise'); if (!price) why.add('noprice');
      }
      if (!lines.length) fail('اكتب كمية لصنف واحد على الأقل');
      if (total >= s.owner_limit) why.add('limit');
      if (!o) { o = { id: id(), no: 'PO-' + today().slice(2, 4) + '-' + String(++db.seq).padStart(4, '0'), supplier_id: u.id, supplier: u.name, created_by: db.role, created_at: now(), events: [] }; db.orders.push(o); log(o, 'created'); }
      Object.assign(o, { lines, total: r3(total), reasons: [...why].sort(), note: (p.note || '').trim() || null, needed_by: p.needed_by || null, status: p.submit ? 'pending' : 'draft', submitted_at: p.submit ? now() : null });
      if (p.submit) log(o, 'pending');
      return o.id;
    },
    po_decide({ p_id, p_ok, p_note }) { const o = find(p_id), t = (p_note || '').trim();
      if (o.status !== 'pending') fail('الطلب مو بانتظار الموافقة'); if (!can('approve')) fail('ما عندك صلاحية توافق');
      if (db.role !== 'owner') { if (o.created_by === db.role) fail('ما ينفع توافق على طلب كتبته إنت'); if (p_ok && o.reasons.length) fail('هالطلب يحتاج موافقة المالك'); }
      if (!p_ok && !t) fail('اكتب سبب الرجوع');
      Object.assign(o, { status: p_ok ? 'approved' : 'returned', decided_by: db.role, decided_at: now(), decision_note: t || null }); log(o, o.status, t); },
    po_mark_sent({ p_id, p_via }) { if (!can('create') && !can('approve')) fail('ما عندك صلاحية'); const o = find(p_id); if (o.status !== 'approved') fail('الطلب لازم يكون معتمد'); Object.assign(o, { status: 'sent', sent_at: now(), sent_via: p_via }); log(o, 'sent', p_via); },
    po_end({ p_id, p_note }) { if (!can('create') && !can('approve')) fail('ما عندك صلاحية'); const o = find(p_id), t = (p_note || '').trim(); if (!t) fail('اكتب السبب'); if (['received', 'closed', 'cancelled'].includes(o.status)) fail('الطلب انقفل من قبل'); o.status = o.status === 'partial' ? 'closed' : 'cancelled'; log(o, o.status, t); },
    po_agree({ p_supplier, p_item, p_price, p_until }) { if (!can('approve')) fail('ما عندك صلاحية'); db.agreed.push({ s: p_supplier, i: p_item, price: N(p_price), at: today(), till: p_until || null }); },
    po_people() { if (db.role !== 'owner') fail('للمالك بس'); return data.people || [{ id: 'writer', name: 'كاتب الطلب', job: 'مثال' }, { id: 'approver', name: 'المعتمد', job: 'مثال' }]; },
    po_settings_save({ p }) { if (db.role !== 'owner') fail('للمالك بس'); Object.assign(db.settings, p); },
    // stands in for the invoice screen
    demo_arrive({ p_id, lines }) { const o = find(p_id), no = String(4100 + db.invoices.length + 1), l = lines.filter(x => x.inv > 0 || x.got > 0); if (!l.length) fail('اكتب كمية وصلت');
      db.invoices.push({ id: id(), po: o.id, no, at: today(), total: r3(l.reduce((s, x) => s + x.inv * x.price, 0)), lines: l }); log(o, 'invoice', no); refresh(o); },
  };
  // the supplier's items are read when they are first needed, and again on every page load
  const ready = async a => { const s = sup(a?.p_supplier || a?.p?.supplier_id || db.orders.find(o => o.id === a?.p_id)?.supplier_id); if (src && s && !s.items) s.items = await src.items(s.id); };
  const call = async (fn, args) => { await ready(args); const was = JSON.stringify(db); try { const r = F[fn](args || {}); keep(); return r === undefined ? null : JSON.parse(JSON.stringify(r)); } catch (e) { db = JSON.parse(was); throw e; } };
  // the examples happened some hours ago; the goods came the day after the order went out
  const back = (t, ms) => t && new Date(new Date(t) - ms).toISOString();
  function shift(o, ms, came) {
    for (const k of ['created_at', 'submitted_at', 'decided_at', 'sent_at']) o[k] = back(o[k], ms);
    for (const e of o.events) e.at = back(e.at, ['invoice', 'partial', 'received'].includes(e.kind) ? ms - came : ms);
  }
  async function start() {
    db = fresh();
    for (const s of data.examples || []) {
      db.role = 'writer'; const p_id = await call('po_save', { p: { supplier_id: s.supplier, submit: s.state !== 'draft', lines: s.lines, note: s.note, needed_by: s.days ? new Date(Date.now() + 108e5 + s.days * 864e5).toISOString().slice(0, 10) : null } });
      db.role = 'owner'; if (['sent', 'arrived'].includes(s.state)) { await call('po_decide', { p_id, p_ok: true }); await call('po_mark_sent', { p_id, p_via: 'whatsapp' }); }
      if (s.state === 'arrived') await call('demo_arrive', { p_id, lines: s.arrive });
      const o = find(p_id); shift(o, (s.ago || 0) * 36e5, s.state === 'arrived' ? 20 * 36e5 : 0);
    }
    db.role = 'owner'; keep();
  }
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { /* start fresh */ }
  if (!db?.orders) await start();
  return { call, roles, now: () => db.role, role: k => { db.role = k; keep(); }, reset: start };
};

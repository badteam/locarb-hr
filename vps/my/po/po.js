'use strict';
/* Orders from the Qurain main store to outside suppliers.
   Screens: home, pick a supplier, its items, review, one order, send to the supplier. */
const SITE = /(^|\.)locarbkw\.com$/.test(location.hostname);
// On our site the orders are in our system and everyone signs in as himself. While po_settings.trial is on, papers are marked
// as samples and nothing leads to a supplier. Anywhere else the page runs demo.js on invented data.
const trial = () => !!demo || !!H?.settings.trial;
const $ = i => document.getElementById(i);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const N = v => Number(v) || 0;
const lat = s => String(s).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫,]/g, '.').replace(/[^\d.]/g, '');
const qf = n => String(Math.round(N(n) * 1000) / 1000);
const num = s => `<span class="num">${esc(s)}</span>`;
// under one dinar in fils, exactly; from one dinar in dinars with three places
const money = (x, en) => { x = N(x); return x && Math.abs(x) < 0.9995 ? `${qf(x * 1000)} ${en ? 'fils' : 'فلس'}` : `${x.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} ${en ? 'KD' : 'د.ك'}`; };
const M = x => { const [a, b] = money(x).split(' '); return `<span class="num">${a}</span> ${b}`; };
const day = (d, en) => d ? new Date(d).toLocaleDateString(en ? 'en-GB' : 'ar-KW-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'Asia/Kuwait' }) : '';
const fullDay = (d, en) => new Date(d).toLocaleDateString(en ? 'en-GB' : 'ar-KW-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kuwait' });
const today = () => new Date(Date.now() + 108e5).toISOString().slice(0, 10);

// the unit words suppliers write on invoices, in both languages
const UNITS = [[/^(ctns?|cartons?|box(es)?|bx|cs|case|كرتون\S*)( |$)|\bctn$/i, 'كرتون', 'Carton'], [/^(kgs?|kilo.*|ك|كغ|كيلو.*)$/i, 'كيلو', 'Kg'], [/^(pcs?|pce|piece|each|ea|nos?|حب.*|قطع.*)$/i, 'حبة', 'Pc'],
  [/^(bags?|كيس|شوال)$/i, 'كيس', 'Bag'], [/^(pkts?|packs?|packets?|باكيت|شد)$/i, 'باكيت', 'Pack'], [/^(tins?|تنكة)$/i, 'تنكة', 'Tin'], [/^(gal.*|gln|جالون)$/i, 'جالون', 'Gallon'], [/^(rolls?|رول)$/i, 'رول', 'Roll'],
  [/^(btls?|bottles?|قنينة)$/i, 'قنينة', 'Bottle'], [/^(trays?|صينية)$/i, 'صينية', 'Tray'], [/^(ltrs?|لتر)$/i, 'لتر', 'Litre'], [/^(bunch.*|ربطة)$/i, 'ربطة', 'Bunch'], [/^علبة$/, 'علبة', 'Can']];
const unit = (u, en) => { const h = UNITS.find(x => x[0].test(String(u || '').trim())); return h ? h[en ? 2 : 1] : (u || (en ? 'Unit' : 'وحدة')); };
const STATUS = { draft: ['مسودة', ''], pending: ['بانتظار الموافقة', 'o'], returned: ['راجع للتعديل', 'r'], approved: ['معتمد، ما انرسل', 'g'], sent: ['انرسل للمورد', 'g'], partial: ['وصل ناقص', 'r'], received: ['وصل كامل', 'g'], closed: ['انقفل ناقص', ''], cancelled: ['ملغي', ''] };
const VIA = { whatsapp: 'واتساب', email: 'إيميل', phone: 'تلفون' };
const WHY = { limit: s => `المجموع وصل حد المالك (${money(s.owner_limit)})`, rise: () => 'فيه سعر زاد', noprice: () => 'فيه صنف بدون سعر' };
const EV = { created: 'انكتب', pending: 'انرسل للموافقة', approved: 'انعتمد', returned: 'رجع للتعديل', sent: 'انرسل للمورد', invoice: 'وصلت فاتورة', partial: 'وصل ناقص', received: 'وصل كامل', closed: 'انقفل', cancelled: 'انلغى' };
const ARROW = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>';

let sb = null, demo = null, H = null, D = null, O = null, busy = false;
const S = { view: 'home', q: '', all: false, lang: 'ar' };

const api = (fn, args = {}) => demo ? demo.call(fn, args) : rpc(fn, args);
async function rpc(fn, args = {}) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new Error(/[؀-ۿ]/.test(error.message) ? error.message : 'ما وصلنا للسيرفر. جرّب مرة ثانية');
  return data;
}
function toast(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { e.hidden = true; }, 3200); }
function paint(html, dock) { $('app').innerHTML = html; $('dock').hidden = !dock; $('dock').innerHTML = dock ? `<div>${dock}</div>` : ''; }
const go = (v, more) => { Object.assign(S, { view: v }, more); draw(); scrollTo(0, 0); };
async function run(f) { if (busy) return; busy = true; try { await f(); } catch (e) { toast(e.message || 'صار خطأ'); } finally { busy = false; } }
async function reload() { H = await api('po_home'); }
const back = (to, t = 'رجوع') => `<button type="button" class="back" data-go="${to}">${ARROW}${t}</button>`;
const canDecide = o => o.status === 'pending' && (H.me.owner || (H.me.approve && o.created_by !== H.me.id && !o.reasons.length));

// ---------- home ----------
function home() {
  const mine = H.orders.filter(canDecide), rest = H.orders.filter(o => !mine.includes(o));
  const open = rest.filter(o => !['received', 'closed', 'cancelled'].includes(o.status)), done = rest.filter(o => ['received', 'closed', 'cancelled'].includes(o.status));
  const row = o => `<button type="button" class="row" data-open="${esc(o.id)}"><span class="x"><span class="nm">${esc(o.supplier)}</span><br><span class="sub">${num(o.no)} · ${day(o.submitted_at || o.created_at)} · ${o.n} صنف</span></span><span class="v">${M(o.total)}<br><span class="tag ${STATUS[o.status][1]}">${o.status === 'pending' && o.reasons.length ? 'بانتظار المالك' : STATUS[o.status][0]}</span></span></button>`;
  paint(`<div class="head"><h1>طلبات الموردين</h1>${H.me.owner ? '<button type="button" class="link" data-go="settings">الإعدادات</button>' : ''}</div>
    <p class="sub">من مخزن القرين الرئيسي</p>
    ${mine.length ? `<h2>ينتظر موافقتك (${mine.length})</h2>` + mine.map(o => `<button type="button" class="card" data-open="${esc(o.id)}"><span class="top"><span class="nm">${esc(o.supplier)}</span><span class="sub num">${esc(o.no)}</span></span><span class="big">${M(o.total)}</span> <span class="sub">${o.n} صنف · ${esc(o.who)}</span>${o.reasons.map(r => `<div class="why">${esc(WHY[r](H.settings))}</div>`).join('')}</button>`).join('') : ''}
    ${open.length ? `<h2>الجارية</h2><div class="list">${open.map(row).join('')}</div>` : ''}
    ${!mine.length && !open.length ? '<p class="empty">ما فيه طلبات مفتوحة</p>' : ''}
    ${done.length ? `<button type="button" class="link" data-do="done">${S.done ? 'اخفِ المنتهية' : `المنتهية (${done.length})`}</button>${S.done ? `<div class="list">${done.map(row).join('')}</div>` : ''}` : ''}`,
  H.me.create ? '<button type="button" class="b ok" data-go="suppliers">طلب جديد</button>' : '');
}

// ---------- pick a supplier ----------
function suppliers() {
  const q = S.q.trim().toLowerCase(), list = H.suppliers.filter(s => !q || s.name.toLowerCase().includes(q));
  paint(`${back('home')}<h1>من أي مورد؟</h1><input id="q" type="search" placeholder="دوّر على المورد" aria-label="دوّر على المورد" value="${esc(S.q)}" style="margin-top:12px">
    <div class="list">${list.map(s => `<button type="button" class="row" data-sup="${esc(s.id)}"><span class="x nm">${esc(s.name)}</span><span class="sub" style="text-align:end;white-space:nowrap">${s.n} صنف<br>${s.last ? day(s.last) : ''}</span></button>`).join('') || '<p class="empty">ما لقينا هالمورد</p>'}</div>`);
}
async function pickSupplier(id, from) {
  paint(`${back('suppliers')}<div class="wait"></div><div class="wait"></div>`);
  const items = await api('po_items', { p_supplier: id });
  D = { id: from?.order.id, supplier: H.suppliers.find(s => s.id === id) || { id, name: from?.order.supplier }, items, by: Object.fromEntries(items.map(i => [i.id, i])), qty: {}, price: {}, note: from?.order.note || '', need: from?.order.needed_by || '', days: H.settings.cover_days };
  for (const l of from?.lines || []) if (D.by[l.id]) { D.qty[l.id] = qf(l.qty); if (N(l.price) !== N(D.by[l.id].p)) D.price[l.id] = qf(N(l.price) * 1000) / 1000 + ''; }
  go('items', { q: '', all: !items.some(used) });
}

// ---------- the supplier's items ----------
const used = i => N(i.w) > 0 || N(i.b) > 0;
// from recorded withdrawals, less what is already on its way; whole units only
const need = i => i.mix ? 0 : Math.max(0, Math.ceil(N(i.w) * D.days / 7 - N(i.oo) - 0.001));
const priceOf = i => D.price[i.id] !== undefined && D.price[i.id] !== '' ? N(D.price[i.id]) : N(i.p);
const limitOf = i => i.fresh && i.baseSrc !== 'agreed' ? H.settings.fresh_rise_pct : H.settings.rise_pct;
const rose = i => i.base != null && priceOf(i) > i.base * (1 + limitOf(i) / 100) + 0.0005;
const chosen = () => D.items.filter(i => N(D.qty[i.id]) > 0);
const total = () => chosen().reduce((a, i) => a + N(D.qty[i.id]) * priceOf(i), 0);
const pack = i => N(i.f) !== 1 && unit(i.u) !== unit(i.iu) ? ` (${qf(i.f)} ${unit(i.iu)})` : '';
function change(i) {
  if (i.src === 'agreed') return `<div class="good">سعر متفق عليه${i.till ? ` لين ${day(i.till)}` : ''}</div>`;
  if (i.was && i.wasAt && i.was < i.p) return `<div class="why">زاد ${M(i.p - i.was)} من ${day(i.wasAt)}، كان ${M(i.was)}</div>`;
  if (i.was && i.wasAt && i.was > i.p) return `<div class="good">نزل ${M(i.was - i.p)} من ${day(i.wasAt)}</div>`;
  return '';
}
const cheaper = i => i.cp && i.cp < priceOf(i) ? `<div class="sub">أرخص عند ${esc(i.cs)}: <b>${M(i.cp)}</b></div>` : '';
function useLine(i) {
  if (i.mix) return '<span class="sub">العبوة مسجلة بأكثر من مقاس، اكتب الكمية بنفسك</span>';
  const n = need(i), buys = Math.round(N(i.b)), low = N(i.b) > 0 && N(i.w) < N(i.b) * 0.7;
  const note = `ينسحب ${qf(Math.round(N(i.w) * 10) / 10)} بالأسبوع${low ? `، ونشتري ${buys}` : ''}${N(i.oo) ? ` · في الطريق ${qf(i.oo)}` : ''}`;
  return n ? `<button type="button" class="fill" data-fill="${esc(i.id)}">خذ ${n}<small>${note}</small></button>` : `<span class="sub">${used(i) ? note : 'ما انسحب هالشهر'}</span>`;
}
function items() {
  const q = S.q.trim().toLowerCase();
  const list = D.items.filter(i => q ? [i.ar, i.en, i.sn].some(x => String(x || '').toLowerCase().includes(q)) : S.all || used(i) || N(D.qty[i.id]) > 0).slice(0, q || !S.all ? 200 : 400);
  const s = D.supplier, rest = D.items.length - D.items.filter(i => used(i) || N(D.qty[i.id]) > 0).length;
  paint(`${back('suppliers', 'الموردين')}<h1>${esc(s.name)}</h1>
    ${s.min ? `<p class="sub">أقل طلب ${M(s.min)}</p>` : ''}
    <div class="chips" role="group" aria-label="الطلب يكفي كم يوم">${[3, 7, 14].concat([3, 7, 14].includes(D.days) ? [] : D.days).map(d => `<button type="button" data-days="${d}" aria-pressed="${d === D.days}">يكفي ${d === 3 ? '3 أيام' : d === 7 ? 'أسبوع' : d === 14 ? 'أسبوعين' : d + ' يوم'}</button>`).join('')}</div>
    ${D.items.some(i => need(i)) ? '<button type="button" class="b no wide" data-do="fillall">عبّي الكميات من السحب الفعلي</button>' : ''}
    <input id="q" type="search" placeholder="دوّر على صنف" aria-label="دوّر على صنف" value="${esc(S.q)}" style="margin-top:12px">
    <div class="list">${list.map(i => `<div class="it"><div class="top"><span class="nm">${esc(i.ar)}</span><span class="p">${i.p ? M(i.p) : 'بدون سعر'}</span></div>
      <div class="top"><span class="en">${esc(i.sn || i.en || '')}</span><span class="sub" style="white-space:nowrap;flex:none">لكل ${esc(unit(i.u))}${pack(i)}</span></div>${change(i)}${cheaper(i)}
      <div class="use"><div>${useLine(i)}</div>${stepper(i)}</div></div>`).join('') || '<p class="empty">ما لقينا هالصنف عند هالمورد</p>'}</div>
    ${!q && rest > 0 ? `<button type="button" class="link" data-do="all">${S.all ? 'الأصناف المستخدمة بس' : `باقي أصناف المورد (${rest})`}</button>` : ''}`, itemsDock());
}
const stepper = i => `<div class="step"><button type="button" data-inc="${esc(i.id)}" aria-label="زيادة">+</button><input id="qty-${esc(i.id)}" class="num" inputmode="decimal" autocomplete="off" data-qty="${esc(i.id)}" value="${esc(D.qty[i.id] ?? '')}" placeholder="0" aria-label="كمية ${esc(i.ar)}"><button type="button" data-dec="${esc(i.id)}" aria-label="نقص">−</button></div>`;
const itemsDock = () => `<div class="sum"><b>${M(total())}</b><span class="sub">${chosen().length} صنف</span></div><button type="button" class="b ok" data-go="review" ${chosen().length ? '' : 'disabled'}>راجع الطلب</button>`;
function setQty(id, v) { if (N(v) > 0) D.qty[id] = v; else delete D.qty[id]; const e = $('qty-' + id); if (e && e !== document.activeElement) e.value = D.qty[id] ?? ''; $('dock').firstChild.innerHTML = S.view === 'items' ? itemsDock() : reviewDock(); }

// ---------- review ----------
function reasons() { const r = []; if (total() >= H.settings.owner_limit) r.push('limit'); if (chosen().some(rose)) r.push('rise'); if (chosen().some(i => !priceOf(i))) r.push('noprice'); return r; }
const reviewDock = () => `<button type="button" class="b ok" data-do="submit">أرسل للموافقة</button><button type="button" class="b no" data-do="draft">احفظ مسودة</button>`;
const reviewTop = () => { const r = reasons(); return `<p class="big">${M(total())}</p>${r.length ? `<div class="ask"><b>يروح للمالك</b>${r.map(x => `<div>${esc(WHY[x](H.settings))}</div>`).join('')}</div>` : '<div class="info">يروح للمعتمد، ما فيه سعر زاد</div>'}`; };
function review() {
  paint(`${back('items', 'الأصناف')}<h1>${esc(D.supplier.name)}</h1><div id="rt">${reviewTop()}</div>
    <div class="list">${chosen().map(i => `<div class="it"><div class="top"><span class="nm">${esc(i.ar)}</span><span class="p" id="lt-${esc(i.id)}">${M(N(D.qty[i.id]) * priceOf(i))}</span></div>
      <div id="lw-${esc(i.id)}">${lineWarn(i)}</div>
      <div class="use"><label class="price"><span class="sub">السعر لكل ${esc(unit(i.u))}</span><input id="pr-${esc(i.id)}" class="num" inputmode="decimal" autocomplete="off" data-price="${esc(i.id)}" value="${esc(D.price[i.id] ?? (i.p ? N(i.p).toFixed(3) : ''))}" aria-label="سعر ${esc(i.ar)} بالدينار"></label>${stepper(i)}</div></div>`).join('')}</div>
    <label class="f">يوصل يوم<input id="need" type="date" min="${today()}" value="${esc(D.need)}"></label>
    <label class="f">ملاحظة للمورد<input id="note" maxlength="300" value="${esc(D.note)}" placeholder="مثلاً: قبل 10 الصبح"></label>`, reviewDock());
}
const SRC = { agreed: 'المتفق عليه', order: 'آخر طلب معتمد', before: 'السعر قبل الزيادة', invoice: 'آخر فاتورة' };
const lineWarn = i => rose(i) ? `<div class="why">أعلى بـ ${M(priceOf(i) - i.base)} من ${SRC[i.baseSrc]} (${M(i.base)})</div>${cheaper(i)}` : cheaper(i);
async function save(submit) {
  const p = { id: D.id, supplier_id: D.supplier.id, submit, note: D.note, needed_by: D.need, lines: chosen().map(i => ({ id: i.id, qty: N(D.qty[i.id]), price: priceOf(i) })) };
  const id = await api('po_save', { p }); await reload(); D = null;
  await openOrder(id); toast(submit ? 'انرسل للموافقة' : 'انحفظت المسودة');
}

// ---------- one order ----------
async function openOrder(id) { O = await api('po_get', { p_id: id }); go('order'); }
function order() {
  const o = O.order, st = STATUS[o.status], m = O.match, came = m.invoices.length > 0, own = H.me.owner;
  const acts = canDecide(o) ? '<button type="button" class="b ok" data-do="approve">اعتمد</button><button type="button" class="b no" data-do="return">رجّعه للتعديل</button>'
    : o.status === 'approved' && (H.me.create || H.me.approve) ? '<button type="button" class="b ok" data-go="send">أرسله للمورد</button>'
    : ['draft', 'returned'].includes(o.status) && H.me.create ? '<button type="button" class="b ok" data-do="edit">كمّل الطلب</button>'
    : trial() && ['sent', 'partial'].includes(o.status) && (H.me.create || H.me.approve) ? '<button type="button" class="b ok" data-do="arrive">جرّب وصول البضاعة</button>' : '';
  const line = l => { const x = m.lines[l.id] || {};
    return `<div class="it"><div class="top"><span class="nm">${esc(l.ar)}</span><span class="p">${M(l.qty * l.price)}</span></div><div class="en">${esc(l.sn || l.en || '')}</div>
      <div class="sub">${num(qf(l.qty))} ${esc(unit(l.u))}${pack(l)} × ${M(l.price)}</div>
      ${l.rise ? `<div class="why">أعلى بـ ${M(l.price - l.ref)} من ${SRC[l.refSrc]} (${M(l.ref)})</div>` : ''}${o.status === 'pending' && l.cp && l.cp < l.price ? `<div class="sub">أرخص عند ${esc(l.cs)}: <b>${M(l.cp)}</b></div>` : ''}</div>`; };
  paint(`${back('home', 'الطلبات')}<div class="head"><h1>${esc(o.supplier)}</h1></div>
    <p class="sub">${num(o.no)} · ${fullDay(o.created_at)} · كتبه ${esc(o.who)}</p>
    <p class="big" style="margin-top:8px">${M(o.total)} <span class="tag ${st[1]}">${st[0]}</span></p>
    ${o.status === 'pending' && o.reasons.length ? `<div class="ask"><b>${own ? 'يحتاج موافقتك' : 'يحتاج موافقة المالك'}</b>${o.reasons.map(r => `<div>${esc(WHY[r](H.settings))}</div>`).join('')}</div>` : ''}
    ${o.status === 'returned' ? `<div class="ask"><b>سبب الرجوع</b><div>${esc(o.decision_note)}</div></div>` : ''}
    ${came ? arrival() : ''}
    ${O.candidates.length ? `<h2>فاتورة من نفس المورد. هي لهالطلب؟</h2><div class="list">${O.candidates.map(c => `<div class="row"><span class="x">${num(c.no || 'بدون رقم')}<br><span class="sub">${day(c.at)} · ${M(c.total)}</span></span><button type="button" class="link" data-link="${esc(c.id)}">اربطها</button></div>`).join('')}</div>` : ''}
    <h2>الأصناف</h2><div class="list">${O.lines.map(line).join('')}</div>
    ${o.needed_by ? `<p style="margin-top:12px">يوصل يوم ${fullDay(o.needed_by)}</p>` : ''}${o.note ? `<p style="margin-top:6px">${esc(o.note)}</p>` : ''}
    ${['sent', 'partial', 'received', 'closed'].includes(o.status) ? '<button type="button" class="link" data-go="send">نص الطلب وورقته</button>' : ''}
    <h2>اللي صار</h2><div class="list">${O.events.map(e => `<div class="row"><span class="x">${EV[e.kind] || esc(e.kind)}${e.note ? `: ${esc(VIA[e.note] || e.note)}` : ''}</span><span class="sub" style="text-align:end">${esc(e.who || '')}<br>${day(e.at)}</span></div>`).join('')}</div>
    ${['draft', 'returned', 'pending', 'approved', 'sent', 'partial'].includes(o.status) && (H.me.create || H.me.approve) ? `<button type="button" class="link" style="color:var(--bad)" data-do="end">${o.status === 'partial' ? 'اقفله ناقص' : 'الغِ الطلب'}</button>` : ''}`, acts);
}
// ordered, billed, arrived: only the differences are coloured
function arrival() {
  const m = O.match, bad = [];
  const rows = O.lines.map(l => { const x = m.lines[l.id] || {}, got = N(x.got), inv = N(x.inv), short = got < l.qty * 0.995, up = x.price && l.price && x.price > l.price * 1.001;
    const over = inv > got + 0.001;
    if (short) bad.push(`${esc(l.ar)}: ناقص ${qf(l.qty - got)} ${esc(unit(l.u))}${over ? `، والفاتورة تحسب ${qf(inv)}` : ''}`);
    else if (over) bad.push(`${esc(l.ar)}: الفاتورة تحسب ${qf(inv)} والواصل ${qf(got)}`);
    if (up) bad.push(`${esc(l.ar)}: الفاتورة أغلى بـ ${M(x.price - l.price)} لكل ${esc(unit(l.u))} (${M((x.price - l.price) * got)} بالمجموع)`);
    const c = (v, r) => `<td class="c"${r ? ' style="color:var(--bad);font-weight:800"' : ''}>${v}</td>`;
    return `<tr><td>${esc(l.ar)}</td>${c(num(qf(l.qty)))}${c(num(qf(inv)), over)}${c(num(qf(got)), short)}</tr>`; });
  for (const e of m.extra) bad.push(`${esc(e.name)}: في الفاتورة ومو في الطلب`);
  return `<h2>الوصول</h2>${bad.length ? `<div class="ask"><b>فروقات</b>${bad.map(b => `<div>${b}</div>`).join('')}</div>` : '<div class="info">كل شي مطابق للطلب، الكمية والسعر</div>'}
    <div class="list"><table><thead><tr><th>الصنف</th><th class="c">طلبنا</th><th class="c">الفاتورة</th><th class="c">وصل</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <p class="sub" style="margin-top:8px">${m.invoices.map(i => `فاتورة ${num(i.no || 'بدون رقم')} · ${day(i.at)}`).join('، ')}</p>`;
}

// ---------- send to the supplier ----------
function orderText(en) {
  const o = O.order, s = H.settings;
  const lines = O.lines.map((l, k) => en ? `${k + 1}. ${latin(l)}: ${qf(l.qty)} ${unit(l.u, true)} x ${money(l.price, true)}` : `${k + 1}. ${l.ar}: ${qf(l.qty)} ${unit(l.u)} × ${money(l.price)}`).join('\n');
  return (trial() ? (en ? 'TEST SAMPLE\n\n' : 'نموذج تجربة\n\n') : '') + (en ? `Hello,\nPurchase order ${o.no} from ${s.company_en || 'LoCarb'}\n\n${lines}\n\nTotal: ${money(o.total, true)}\nDeliver to: ${s.deliver_en || 'Qurain main store'}${o.needed_by ? `\nNeeded on: ${fullDay(o.needed_by, true)}` : ''}${o.note ? `\nNote: ${o.note}` : ''}\n\nPlease confirm the quantities and prices, and write ${o.no} on the invoice.`
    : `السلام عليكم،\nطلب شراء رقم ${o.no} من ${s.company_ar || 'لوكارب'}\n\n${lines}\n\nالمجموع: ${money(o.total)}\nالتوصيل: ${s.deliver_ar || 'مخزن القرين الرئيسي'}${o.needed_by ? `\nيوصل يوم: ${fullDay(o.needed_by)}` : ''}${o.note ? `\nملاحظة: ${o.note}` : ''}\n\nنرجو تأكيد الكمية والسعر، وكتابة رقم الطلب ${o.no} على الفاتورة.`);
}
// English paper: the supplier's own wording when it is in English, else our English name
const latin = l => [l.sn, l.en].find(x => x && !/[؀-ۿ]/.test(x)) || l.en || l.ar;
const phoneOf = () => (O.contacts || []).find(c => c.phone)?.phone || O.phone || '';
const mailOf = () => (O.contacts || []).find(c => c.email)?.email || O.email || '';
const intl = p => { let d = String(p).replace(/\D/g, '').replace(/^00/, ''); return d.length === 8 ? '965' + d : d; };
function send() {
  const en = S.lang === 'en', o = O.order, t = orderText(en), ph = phoneOf(), ml = mailOf();
  paint(`${back('order', o.no)}<h1>أرسله للمورد</h1>
    <div class="chips" role="group" aria-label="لغة الطلب"><button type="button" data-lang="ar" aria-pressed="${!en}">عربي</button><button type="button" data-lang="en" aria-pressed="${en}">English</button></div>
    <h2>نص الواتساب</h2><textarea id="txt" rows="${Math.min(16, t.split('\n').length + 2)}" dir="${en ? 'ltr' : 'rtl'}" style="margin-top:8px">${esc(t)}</textarea>
    <button type="button" class="b ok wide" data-do="copy">انسخ النص</button>
    ${trial() ? '<p class="sub" style="margin-top:8px">في التجربة ما ينرسل شي لأي مورد. على الحي يطلع هني زر يفتح واتساب المورد بالنص جاهز.</p>'
      : ph ? `<a class="b no wide" id="wa" target="_blank" rel="noopener" href="https://wa.me/${esc(intl(ph))}?text=${encodeURIComponent(t)}">افتح واتساب المورد (${num(ph)})</a>` : '<p class="err">ما عندنا رقم لهالمورد. أضفه من صفحة الموردين.</p>'}
    ${!trial() && ml ? `<a class="b no wide" id="ml" href="mailto:${esc(ml)}?subject=${encodeURIComponent((en ? 'Purchase order ' : 'طلب شراء ') + o.no)}&body=${encodeURIComponent(t)}">افتح إيميل للمورد</a>` : ''}
    <h2>ورقة الطلب</h2><div id="paper"><div class="wait"></div></div>
    <button type="button" class="b no wide" data-do="pdf">نزّل ورقة PDF</button>`,
  o.status === 'approved' ? '<button type="button" class="b ok" data-sent="whatsapp">انرسل واتساب</button><button type="button" class="b no" data-sent="email">إيميل</button><button type="button" class="b no" data-sent="phone">تلفون</button>' : '');
  papers(en).then(p => { const b = $('paper'); if (b) b.innerHTML = p.map((c, i) => `<img class="paper" alt="ورقة الطلب ${i + 1}" src="${c.toDataURL('image/jpeg', 0.85)}">`).join(''); }).catch(() => { const b = $('paper'); if (b) b.innerHTML = '<p class="err">ما قدرنا نرسم الورقة على هالجهاز</p>'; });
}

// ---------- the paper: drawn once, used on screen and as a PDF (A4, 200 dpi) ----------
let logo = null;
const loadLogo = () => logo || (logo = new Promise(r => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = SITE ? '/images/lor.png' : 'lor.png'; }));
async function papers(en) {
  const im = await loadLogo();
  try { await Promise.all([500, 700, 900].map(w => document.fonts.load(`${w} 30px Tajawal`, 'طلب Order'))); } catch { /* the system font is used */ }
  return drawPaper(O, H.settings, en, im, (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h }));
}
function drawPaper(O, s, en, im, make) {
  const W = 1654, Hh = 2339, P = 120, o = O.order, out = []; let c, y;
  const X = en ? x => P + x : x => W - P - x, side = en ? 'left' : 'right', far = en ? 'right' : 'left', F = (w, z) => `${w} ${z}px Tajawal, "Geeza Pro", Tahoma, sans-serif`;
  const put = (t, x, yy, w, z, col = '#2A1C12', al = side, dir) => { c.font = F(w, z); c.fillStyle = col; c.textAlign = al; c.direction = dir || (en ? 'ltr' : 'rtl'); c.fillText(t, X(x), yy); };
  const wrap = (t, max, w, z) => { c.font = F(w, z); const r = []; let l = ''; for (const k of String(t || '').split(/\s+/)) { const n = l ? l + ' ' + k : k; if (c.measureText(n).width > max && l) { r.push(l); l = k; } else l = n; } if (l) r.push(l); return r; };
  const T = en ? { h: 'Purchase order', no: 'Order no.', d: 'Date', to: 'Supplier', at: 'Deliver to', by: 'Needed on', i: 'Item', q: 'Qty', u: 'Unit', p: 'Price (KD)', t: 'Total (KD)', sum: 'Total', n: 'Note', f: `Write ${o.no} on the invoice. We pay the prices and quantities on this order only.`, pg: 'Page', ok: 'Approved' }
    : { h: 'طلب شراء', no: 'رقم الطلب', d: 'التاريخ', to: 'المورد', at: 'التوصيل', by: 'يوصل يوم', i: 'الصنف', q: 'الكمية', u: 'الوحدة', p: 'السعر (د.ك)', t: 'المجموع (د.ك)', sum: 'المجموع', n: 'ملاحظة', f: `يرجى كتابة رقم الطلب ${o.no} على الفاتورة. الدفع حسب الأسعار والكميات في هذا الطلب فقط.`, pg: 'صفحة', ok: 'معتمد' };
  const FW = W - 2 * P, col = [0, 70, 790, 930, 1055, FW];   // no, item, qty, unit, price, total
  const page = () => { const cv = make(W, Hh); c = cv.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, W, Hh); c.textBaseline = 'alphabetic'; out.push(cv);
    if (im) { const h = 190, w = h * im.width / im.height; c.drawImage(im, en ? W - P - w : P, 70, w, h); }
    put(T.h, 0, 160, 900, 72); put(en ? s.company_en || 'LoCarb' : s.company_ar || 'لوكارب', 0, 222, 700, 30, '#6F5C4B');
    if (s.trial) put(en ? 'Test sample, not a real order' : 'نموذج تجربة، ليس طلباً حقيقياً', 0, 270, 800, 28, '#A62B1F');
    c.fillStyle = '#FF7A00'; c.fillRect(P, 290, FW, 6); y = 350; };
  const heads = () => { c.fillStyle = '#F5EEE3'; c.fillRect(P, y, FW, 62); y += 41; put('#', 14, y, 700, 26, '#6F5C4B'); put(T.i, col[1], y, 700, 26, '#6F5C4B'); put(T.q, col[2], y, 700, 26, '#6F5C4B', 'center'); put(T.u, col[3], y, 700, 26, '#6F5C4B', 'center'); put(T.p, col[4] + 60, y, 700, 26, '#6F5C4B', 'center'); put(T.t, col[5] - 14, y, 700, 26, '#6F5C4B', far); y += 21; };
  page();
  const half = FW / 2 + 20, info = [[T.to, o.supplier, T.no, o.no], [T.at, en ? s.deliver_en || 'Qurain main store' : s.deliver_ar || 'مخزن القرين الرئيسي', T.d, fullDay(o.decided_at || o.created_at, en)]];
  if (o.needed_by) info.push(['', '', T.by, fullDay(o.needed_by, en)]);
  for (const [a, b, a2, b2] of info) { put(a, 0, y + 24, 500, 25, '#6F5C4B'); put(a2, half + 180, y + 24, 500, 25, '#6F5C4B'); const l = wrap(b, half + 100, 700, 32).slice(0, 2); l.forEach((t, k) => put(t, 0, y + 66 + k * 40, 700, 32)); put(b2, half + 180, y + 66, 700, 32, '#2A1C12', side); y += 84 + Math.max(1, l.length) * 32; }
  y += 14; heads();
  O.lines.forEach((l, k) => {
    const main = wrap(en ? latin(l) : l.ar, 660, 700, 30), sub = !en && l.sn && l.sn !== l.ar ? wrap(l.sn, 660, 500, 23).slice(0, 1) : [], h = 32 + main.length * 38 + sub.length * 30;
    if (y + h > Hh - 330) { page(); heads(); }
    const b = y + 46; put(String(k + 1), 14, b, 500, 26, '#6F5C4B'); main.forEach((t, j) => put(t, col[1], b + j * 38, 700, 30)); sub.forEach(t => put(t, col[1], b + main.length * 38 - 4, 500, 23, '#6F5C4B', side, /[؀-ۿ]/.test(t) ? 'rtl' : 'ltr'));
    put(qf(l.qty), col[2], b, 900, 32, '#2A1C12', 'center', 'ltr'); put(unit(l.u, en), col[3], b, 500, 28, '#2A1C12', 'center'); put(N(l.price).toFixed(3), col[4] + 60, b, 500, 30, '#2A1C12', 'center', 'ltr'); put((l.qty * l.price).toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 }), col[5] - 14, b, 700, 30, '#2A1C12', far, 'ltr');
    y += h; c.fillStyle = '#E4D8C7'; c.fillRect(P, y, FW, 2);
  });
  c.fillStyle = '#2A1C12'; c.fillRect(P, y + 24, FW, 86); put(T.sum, 24, y + 80, 900, 36, '#fff'); put(money(o.total, en), FW - 14, y + 80, 900, 38, '#fff', far); y += 160;
  if (o.note) { put(T.n, 0, y, 500, 25, '#6F5C4B'); wrap(o.note, FW, 500, 30).slice(0, 3).forEach((t, k) => put(t, 0, y + 42 + k * 38, 500, 30)); }
  out.forEach((cv, k) => { c = cv.getContext('2d'); c.fillStyle = '#E4D8C7'; c.fillRect(P, Hh - 150, FW, 2); put(T.f, 0, Hh - 105, 500, 24, '#6F5C4B'); put(`${T.pg} ${k + 1} / ${out.length}`, FW, Hh - 65, 500, 24, '#6F5C4B', far); if (o.decided_at) put(`${T.ok} ${fullDay(o.decided_at, en)}`, 0, Hh - 65, 700, 24, '#1D6B38'); });
  return out;
}
// one JPEG per page inside a plain PDF
function pdfOf(jpegs, w, h) {
  const te = new TextEncoder(), parts = [], at = []; let n = 0;
  const add = b => { if (typeof b === 'string') b = te.encode(b); parts.push(b); n += b.length; }, obj = (i, ...b) => { at[i] = n; add(`${i} 0 obj\n`); b.forEach(add); add('\nendobj\n'); };
  add('%PDF-1.4\n'); const kids = jpegs.map((_, k) => `${3 + k * 3} 0 R`).join(' ');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Kids[${kids}]/Count ${jpegs.length}>>`);
  jpegs.forEach((j, k) => { const p = 3 + k * 3, s = 'q 595.28 0 0 841.89 0 0 cm /I Do Q';
    obj(p, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${p + 1} 0 R>>>>/Contents ${p + 2} 0 R>>`);
    obj(p + 1, `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>stream\n`, j, '\nendstream');
    obj(p + 2, `<</Length ${s.length}>>stream\n${s}\nendstream`); });
  const x = n, cnt = at.length; add(`xref\n0 ${cnt}\n0000000000 65535 f \n`); for (let i = 1; i < cnt; i++) add(String(at[i]).padStart(10, '0') + ' 00000 n \n');
  add(`trailer<</Size ${cnt}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
async function savePdf() {
  const p = await papers(S.lang === 'en');
  const j = p.map(c => Uint8Array.from(atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]), x => x.charCodeAt(0)));
  const f = `${O.order.no}-${S.lang}.pdf`, blob = pdfOf(j, p[0].width, p[0].height);
  if (window.claude?.use) { const d = await window.claude.use('downloads'); if (!d) throw new Error('التنزيل مو متاح هني. افتح الصفحة من كلود'); try { await d.save({ filename: f, data: blob }); } catch { toast('ما انحفظ الملف'); } return; }
  const file = new File([blob], f, { type: blob.type });
  if (navigator.canShare?.({ files: [file] }) && /iPhone|iPad|Android/.test(navigator.userAgent)) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: f }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
}

// ---------- settings (owner) ----------
async function settings() {
  paint(`${back('home')}<h1>الإعدادات</h1><div class="wait"></div>`);
  const s = H.settings, people = await api('po_people');
  if (S.view !== 'settings') return;
  const list = k => people.map(p => `<label class="pick"><input type="checkbox" name="${k}" value="${esc(p.id)}" ${(s[k] || []).includes(p.id) ? 'checked' : ''}><i>${esc(p.name)}<br><span class="sub">${esc(p.job || '')}</span></i></label>`).join('');
  const f = (id, t, v, u) => `<label class="f">${t}<input id="${id}" class="num" inputmode="decimal" value="${esc(v)}"><span class="sub">${u}</span></label>`;
  paint(`${back('home')}<h1>الإعدادات</h1>
    <h2>متى يحتاج الطلب موافقة المالك؟</h2>
    ${f('s-lim', 'إذا المجموع وصل', qf(s.owner_limit), 'دينار')}${f('s-rise', 'إذا السعر زاد أكثر من', qf(s.rise_pct), '%، وصفر يعني أي زيادة')}${f('s-fresh', 'الخضار والفواكه: إذا زاد أكثر من', qf(s.fresh_rise_pct), '%، لأن سعرها يتغير كل يوم')}
    ${f('s-days', 'الاقتراح يكفي كم يوم', qf(s.cover_days), 'يوم')}
    <h2>منو يكتب الطلب</h2><div class="list">${list('creators')}</div>
    <h2>منو يعتمد الطلب العادي</h2><div class="list">${list('approvers')}</div>
    <p class="sub" style="margin-top:10px">اللي يكتب الطلب ما يقدر يعتمده بنفسه. الملاك يقدرون على كل شي.</p>`, '<button type="button" class="b ok" data-do="savesettings">احفظ</button>');
}

// ---------- small sheets ----------
function ask(title, label, btn, ok) {
  const v = $('veil'); v.innerHTML = `<form><h1 style="font-size:1.35rem">${title}</h1><label class="f">${label}<textarea id="why" rows="2" maxlength="300" required></textarea></label><div style="display:flex;gap:9px;margin-top:14px"><button class="b ok">${btn}</button><button type="button" class="b no" data-do="shut">رجوع</button></div></form>`; v.hidden = false; $('why').focus();
  v.firstChild.onsubmit = e => { e.preventDefault(); const t = $('why').value.trim(); if (t) run(async () => { await ok(t); v.hidden = true; }); };
}
// test copy only: on the live system these numbers come from the existing invoice screen
function arriveSheet() {
  const v = $('veil');
  v.innerHTML = `<form><h1 style="font-size:1.35rem">وصول البضاعة (تجربة)</h1><p class="sub" style="margin-top:6px">على الحي هالأرقام تجي لحالها من شاشة استلام الفواتير الموجودة. غيّر أي رقم وشوف الفرق.</p>
    ${O.lines.map((l, k) => { const left = Math.max(0, l.qty - N(O.match.lines[l.id]?.got)); return `<div class="it"><div class="nm">${esc(l.ar)}</div><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:8px">${[['inv', 'بالفاتورة', qf(left)], ['got', 'وصل', qf(left)], ['price', 'السعر', N(l.price).toFixed(3)]].map(([n, t, x]) => `<label class="sub">${t}<input id="a-${n}-${k}" class="num" inputmode="decimal" value="${x}" style="text-align:center;font-weight:800;color:var(--ink)"></label>`).join('')}</div></div>`; }).join('')}
    <div style="display:flex;gap:9px;margin-top:14px"><button class="b ok">سجّل الوصول</button><button type="button" class="b no" data-do="shut">رجوع</button></div></form>`; v.hidden = false;
  v.firstChild.onsubmit = e => { e.preventDefault(); run(async () => { const g = (n, k) => N(lat($(`a-${n}-${k}`).value));
    await api(demo ? 'demo_arrive' : 'po_trial_arrive', { p_id: O.order.id, [demo ? 'lines' : 'p_lines']: O.lines.map((l, k) => ({ id: l.id, inv: g('inv', k), got: g('got', k), price: g('price', k) })) }); v.hidden = true; await reload(); await openOrder(O.order.id); }); };
}

const VIEWS = { home, suppliers, items, review, order, send, settings };
const draw = () => { VIEWS[S.view](); if (S.view !== 'order' && S.view !== 'send') history.replaceState?.(null, '', location.pathname + location.search); };
const DO = {
  done: () => { S.done = !S.done; draw(); }, all: () => { S.all = !S.all; draw(); }, shut: () => { $('veil').hidden = true; },
  fillall: () => { let n = 0; for (const i of D.items) if (need(i) && !N(D.qty[i.id])) { D.qty[i.id] = String(need(i)); n++; } draw(); toast(n ? `تعبّت ${n} صنف. راجع الكميات` : 'كل الأصناف فيها كمية'); },
  submit: () => run(() => save(true)), draft: () => run(() => save(false)), edit: () => run(() => pickSupplier(O.order.supplier_id, O)),
  approve: () => run(async () => { await api('po_decide', { p_id: O.order.id, p_ok: true }); await reload(); await openOrder(O.order.id); toast('انعتمد الطلب'); }),
  return: () => ask('رجّعه للتعديل', 'شنو اللي يتغير؟', 'رجّعه', async t => { await api('po_decide', { p_id: O.order.id, p_ok: false, p_note: t }); await reload(); go('home'); toast('رجع للي كتبه'); }),
  end: () => ask(O.order.status === 'partial' ? 'اقفل الطلب ناقص' : 'الغِ الطلب', 'السبب', 'أكّد', async t => { await api('po_end', { p_id: O.order.id, p_note: t }); await reload(); await openOrder(O.order.id); }),
  again: () => run(async () => { await demo.reset(); await reload(); who(); go('home'); toast('رجعت الأمثلة مثل ما كانت'); }),
  arrive: arriveSheet, pdf: () => run(savePdf),
  copy: async () => { try { await navigator.clipboard.writeText($('txt').value); toast('انتسخ النص'); } catch { $('txt').select(); toast('حدد النص وانسخه'); } },
  savesettings: () => run(async () => { const g = i => N(lat($(i).value)), c = k => [...document.querySelectorAll(`[name=${k}]:checked`)].map(e => e.value);
    if (g('s-days') < 1) throw new Error('الأيام لازم تكون يوم على الأقل');
    await api('po_settings_save', { p: { owner_limit: g('s-lim'), rise_pct: g('s-rise'), fresh_rise_pct: g('s-fresh'), cover_days: Math.min(60, Math.round(g('s-days'))), creators: c('creators'), approvers: c('approvers') } }); await reload(); go('home'); toast('انحفظت الإعدادات'); }),
};
document.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t || t.type === 'submit') return; const d = t.dataset;
  if (d.go) { if (d.go === 'suppliers' && S.view === 'items' && !D?.id && chosen().length) S.keep = D; go(d.go, d.go === 'suppliers' || d.go === 'items' ? { q: '' } : {}); }
  else if (d.do) DO[d.do]();
  else if (d.open) run(() => openOrder(d.open));
  else if (d.sup) run(async () => { if (S.keep?.supplier.id === d.sup) { D = S.keep; S.keep = null; go('items', { q: '' }); } else await pickSupplier(d.sup); });
  else if (d.days) { D.days = N(d.days); draw(); }
  else if (d.fill) setQty(d.fill, String(need(D.by[d.fill])));
  else if (d.inc || d.dec) { const id = d.inc || d.dec; setQty(id, qf(Math.max(0, N(D.qty[id]) + (d.inc ? 1 : -1)))); if (S.view === 'review') line(id); }
  else if (d.lang) { S.lang = d.lang; draw(); }
  else if (d.sent) run(async () => { await api('po_mark_sent', { p_id: O.order.id, p_via: d.sent }); await reload(); await openOrder(O.order.id); toast('تسجّل إنه انرسل'); });
  else if (d.link) run(async () => { await api('po_link', { p_id: O.order.id, p_invoice: d.link }); await reload(); await openOrder(O.order.id); });
  else if (d.role) run(async () => { demo.role(d.role); await reload(); who(); go('home'); });
});
function line(id) { const i = D.by[id]; $('lt-' + id).innerHTML = M(N(D.qty[id]) * priceOf(i)); $('lw-' + id).innerHTML = lineWarn(i); $('rt').innerHTML = reviewTop(); }
document.addEventListener('input', e => { const t = e.target, d = t.dataset;
  if (d.qty) { const v = lat(t.value); if (v !== t.value) t.value = v; setQty(d.qty, v); if (S.view === 'review') line(d.qty); }
  else if (d.price) { const v = lat(t.value); if (v !== t.value) t.value = v; D.price[d.price] = v; line(d.price); }
  else if (t.id === 'q') { S.q = t.value; const p = t.selectionStart; draw(); const q = $('q'); q.focus(); try { q.setSelectionRange(p, p); } catch { /* search fields on some phones */ } }
  else if (t.id === 'need') D.need = t.value; else if (t.id === 'note') D.note = t.value;
});
function who() {
  const w = $('who'); w.hidden = !trial(); if (!trial()) return;
  w.innerHTML = demo ? `<div><span>نسخة تجربة. الأسعار حقيقية من الفواتير، والطلبات أمثلة، وما ينرسل شي.</span>${demo.roles.map(r => `<button type="button" data-role="${r.k}" aria-pressed="${r.k === demo.now()}">${r.t}</button>`).join('')}<button type="button" data-do="again">من جديد</button></div>`
    : '<div><span>نسخة تجربة. الأسعار من النظام مباشرة، والطلبات مشتركة بينكم، وما ينرسل شي لأي مورد.</span></div>';
}
// a waiting order shows by itself: the list is read again every half minute, and when the page is opened again
async function fresh() { if (!SITE || busy || document.hidden || S.view !== 'home' || !H) return; const was = JSON.stringify(H.orders); try { await reload(); } catch { return; } if (S.view === 'home' && was !== JSON.stringify(H.orders)) draw(); }
setInterval(fresh, 3e4); document.addEventListener('visibilitychange', fresh);

async function boot() {
  try {
    const add = (src, bad) => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error(bad)); document.head.append(s); });
    if (SITE) {
      await add('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js', 'النت ضعيف. حدّث الصفحة');
      sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_', { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
      if (!(await sb.auth.getSession()).data.session) { paint('<h1>سجّل دخول أول</h1><p class="sub">ادخل البوابة وافتح «طلبات الموردين» من هناك.</p><a class="b ok wide" href="/my/">افتح البوابة</a>'); return; }
    }
    else {
      await add('demo.js?v=3', 'نسخة التجربة ما انفتحت. حدّث الصفحة');
      demo = await window.poDemo();
    }
    await reload(); who(); const id = location.hash.slice(1); if (/^[0-9a-f-]{36}$/.test(id)) await openOrder(id); else draw();
  } catch (e) { paint(`<h1>طلبات الموردين</h1><p class="err">${esc(e.message)}</p>`); }
}
if (typeof document !== 'undefined') boot();

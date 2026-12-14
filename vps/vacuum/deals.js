/* LoCarb Products & Vacuum shop: quantity offer in the cart.
   The more meals in the order, the lower the price per meal (set by the owner in the settings).
   Shown to customers as "free meals" and prices only: no percentage and no word "discount" (MOCI advertising rules).
   The price always comes from the server (vacuum_quote), the same calculation used when the order is placed. */
(function () {
  if (window.__vxDeals) return; window.__vxDeals = true;
  var SB = 'https://kuvccaqlyyskuvwoykbs.supabase.co', KEY = 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_';
  var ar = function () { return (document.documentElement.lang || 'ar') !== 'en'; };
  var T = function (a, e) { return ar() ? a : e; };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  var esc = function (x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var body = document.getElementById('cartBody'); if (!body) return;
  // how many meals the customer effectively gets free = money saved on meals / average meal price (rounded down, tiny tolerance)
  // tolerance: max_pct is 33.3 (not exactly a third) and unit prices are rounded UP to 0.001,
  // so the saving lands a hair under a whole meal (15 meals -> 4.99). Allow ~0.0015 meal per meal, nothing more.
  function tolFor(m) { return 0.005 + 0.0015 * m; }
  function freeOf(q) {
    var save = 0, list = 0, n = 0;
    (q.lines || []).forEach(function (l) { var a = Number(l.list), u = Number(l.unit), k = Number(l.qty); if (!l.upsell && u < a) { save += (a - u) * k; list += a * k; n += k; } });
    return n && list ? Math.floor(save / (list / n) + tolFor(n)) : 0;
  }
  function pctAt(q, m) { var st = Number(q.start), fu = Number(q.full), mx = Number(q.max_pct); return m < st ? 0 : Math.min(mx, mx * (m - st + 1) / (fu - st + 1)); }
  function freeAt(q, m) { return Math.floor(m * pctAt(q, m) / 100 + tolFor(m)); }
  (function () { var s = document.createElement('style'); s.textContent = '.vd-note{font-size:.76rem;font-weight:500;opacity:.72;line-height:1.35;margin-top:2px}'; document.head.appendChild(s); })();
  var Q = null, lastKey = '', busy = false, timer = null, holdH = 0;

  var css = document.createElement('style');
  css.textContent =
    '.vd-row{display:flex;justify-content:space-between;color:#3E8E41;font-weight:700}' +
    '.vd-old{text-decoration:line-through;opacity:.55;font-weight:500;margin-inline-end:6px}' +
    '.vd-nudge{display:flex;gap:8px;align-items:center;background:rgba(255,119,0,.10);border:1px dashed #FF7700;border-radius:14px;padding:8px 12px;font-size:.86rem;font-weight:600;line-height:1.35}' +
    '.vd-nudge b{color:#E86A00}.vd-nudge .vd-ic{font-size:1.3rem}' +
    '.vd-meter{height:6px;border-radius:99px;background:rgba(0,0,0,.08);overflow:hidden;margin-top:6px}' +
    '.vd-meter i{display:block;height:100%;background:linear-gradient(90deg,#3E8E41,#FF7700);border-radius:99px;transition:width .4s}' +
    // devices: iPhone zoom on focus, small tap targets, cart sheet scroll on short screens
    'input[type=date],input[type=number],input[type=tel],input[type=text],select,textarea{font-size:16px}' +
    'input[type=date]{min-height:40px}' +
    '@media (max-width:900px){.cart{max-height:88dvh;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}}' +
    '.pay label.on{border-color:#FF7700;background:rgba(255,119,0,.08)}' +
    '.vd.up button,.vd.rw button,.up-it button{min-height:40px;min-width:40px}' +
    '.vdb:focus-visible{outline:3px solid #16190F;outline-offset:3px}' +
    // three sizes (100 / 150 / 200) on one row
    '.sizes{grid-template-columns:repeat(auto-fit,minmax(0,1fr))}.sizes button{padding:6px 2px;gap:2px}' +
// meals outside the quantity offer (menu_items.info.no_deal): small neutral tag on the card
'.nodeal{width:max-content;max-width:100%;font-size:.72rem;font-weight:600;line-height:1.3;color:var(--muted,#6b6b6b);background:rgba(0,0,0,.05);border:1px solid rgba(0,0,0,.1);border-radius:999px;padding:2px 9px}';
  document.head.appendChild(css);
  // older Safari / Huawei browsers without :has(): mark the chosen payment option with a class
  function payMark() { document.querySelectorAll('.pay label').forEach(function (l) { var i = l.querySelector('input'); l.classList.toggle('on', !!(i && i.checked)); }); }
  document.addEventListener('change', function (e) { if (e.target && e.target.closest && e.target.closest('.pay')) payMark(); });
  setTimeout(payMark, 0);

  function cart() {
    try { var c = JSON.parse(localStorage.getItem('lcv-cart-live') || '{}'); return Object.keys(c).filter(function (k) { return c[k] > 0; }).map(function (k) { return { recipe_id: k, qty: c[k] }; }); }
    catch (e) { return []; }
  }
  async function quote(items) {
    var r = await fetch(SB + '/rest/v1/rpc/vacuum_quote', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p: { items: items, fulfil: pickup() ? 'pickup' : 'delivery' } }) });
    if (!r.ok) throw new Error('quote'); return r.json();
  }
  function paint() {
    obs.disconnect();
    try {
      body.querySelectorAll('.vd').forEach(function (x) { x.remove(); });
      var sum = body.querySelector('.sum'), tot = sum && sum.querySelector('.tot');
      if (!Q || !sum || !tot) return;
      var disc = Q.on && Number(Q.discount) > 0;
      if (disc) {
        var row = document.createElement('div'); row.className = 'vd vd-row';
        var fr = freeOf(Q);
        row.innerHTML = '<span>' + (fr > 0 ? '🎁 ' + T('<span class="num">' + fr + '</span> من وجباتك صارت ببلاش', '<span class="num">' + fr + '</span> of your meals ' + (fr > 1 ? 'are' : 'is') + ' free') : T('سعر الكمية', 'Bulk price')) + '</span><span class="num">−' + kd(Q.discount) + '</span>';
        sum.insertBefore(row, tot);
        var v = tot.querySelector('.num');
        if (v) v.innerHTML = '<span class="vd vd-old">' + kd(Q.subtotal) + '</span> ' + kd(Q.total) + ' ' + T('د.ك', 'KD');
        if (fr > 0) {
          var nt = document.createElement('div'); nt.className = 'vd vd-note';
          nt.textContent = T('الوجبات المجانية من نفس الوجبات اللي اخترتها', 'The free meals come from the same meals you picked');
          sum.insertBefore(nt, tot.nextSibling);
        }
      }
      var bt = document.getElementById('barT'); if (bt && disc) bt.textContent = kd(Q.total) + ' ' + T('د.ك', 'KD');
      var send = document.getElementById('send'); if (send && disc) { var sn = send.querySelector('.num'); if (sn) sn.textContent = kd(Q.total); }
      if (Q.on && Number(Q.no_deal_meals) > 0) { var ndn = document.createElement('div'); ndn.className = 'vd vd-note'; ndn.textContent = T('الوجبات اللي خارج العرض ما تنحسب', "Meals outside the offer don't count"); sum.appendChild(ndn); }
paintRewards(Q);
      if (!Q.on) return;
      // nudge: how much better it gets with one more meal
      var n = document.createElement('div'); n.className = 'vd vd-nudge';
      var maxed = Number(Q.pct) >= Number(Q.max_pct);
      if (Q.meals < 1) return;
      var full = Number(Q.full), fullFree = freeAt(Q, full);
      var base = freeAt(Q, Q.meals), frNow = Math.min(freeOf(Q), base), k = 0, frNext = base;
      for (var mm = Q.meals + 1; mm <= full; mm++) { var f2 = freeAt(Q, mm); if (f2 > base) { k = mm - Q.meals; frNext = f2; break; } }
      var mw = function (x) { return x === 1 ? '<b>وجبة</b>' : x === 2 ? '<b>وجبتين</b>' : '<b>' + x + '</b> ' + (x < 11 ? 'وجبات' : 'وجبة'); };
      if (maxed || !k) n.innerHTML = '<span class="vd-ic">🎉</span><span>' + T('وصلت لأعلى عرض: <b>' + fullFree + '</b> من كل <b>' + full + '</b> وجبة ببلاش', 'Top offer reached: <b>' + fullFree + '</b> of every <b>' + full + '</b> meals are free') + '</span>';
      else n.innerHTML = '<span class="vd-ic">🎁</span><span>' + T('كل <b>' + full + '</b> وجبة تطلبها، <b>' + fullFree + '</b> منها ببلاش', 'Out of every <b>' + full + '</b> meals you order, <b>' + fullFree + '</b> are free') + '<br>' +
        (frNow ? T('الحين <b>' + frNow + '</b> من وجباتك صارت ببلاش. ', 'Right now <b>' + frNow + '</b> of your meals ' + (frNow > 1 ? 'are' : 'is') + ' free. ') : '') +
        (frNow === base ? T('زيد ' + mw(k) + ' وتصير <b>' + frNext + '</b> من وجباتك ببلاش', 'Add <b>' + k + '</b> more and <b>' + frNext + '</b> of your meals will be free') : '') + '</span>';
      var wrap = document.createElement('div'); wrap.style.flex = '1'; wrap.appendChild(n.lastChild);
      var m = document.createElement('div'); m.className = 'vd-meter'; m.innerHTML = '<i style="width:' + Math.min(100, Math.round(Q.meals / Q.full * 100)) + '%"></i>'; wrap.appendChild(m);
      n.appendChild(wrap);
      sum.parentNode.insertBefore(n, sum.nextSibling);
    } finally { obs.observe(body, { childList: true, subtree: true }); body.style.minHeight = ''; holdH = body.offsetHeight; }
  }
  function refresh() {
    // keep the cart's height while the new price loads, so the drawer doesn't shrink and jump on every +/-
    if (holdH && !body.style.minHeight && body.offsetHeight < holdH - 4) body.style.minHeight = holdH + 'px';
    clearTimeout(timer);
    timer = setTimeout(async function () {
      var items = cart(), key = JSON.stringify(items) + document.documentElement.lang + pickup();
      if (!items.length) { Q = null; lastKey = key; paint(); return; }
      if (key === lastKey && Q) { paint(); return; }
      if (busy) return refresh(); busy = true;
      try { Q = await quote(items); lastKey = key; } catch (e) { Q = null; }
      busy = false; paint();
    }, 150);
  }
  var obs = new MutationObserver(refresh);
  obs.observe(body, { childList: true, subtree: true });
  refresh();


  /* ---------- rewards: delivery fee, progress bar with a running mascot, gift tiers, "with your order" snacks ---------- */
  var RWCSS = document.createElement('style');
  RWCSS.textContent =
    '.rw{position:relative;margin:4px 0 2px;padding:12px 12px 10px;border-radius:18px;background:#16190F;color:#fff;overflow:hidden;isolation:isolate}' +
    '.rw::before{content:"";position:absolute;inset:0;z-index:-1;background:radial-gradient(circle at 15% 0%,rgba(255,170,60,.35),transparent 55%),radial-gradient(circle at 100% 100%,rgba(62,142,65,.35),transparent 50%)}' +
    '.rw-t{font-weight:800;font-size:.95rem;line-height:1.4;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.rw-t b{color:#FFC14D;font-size:1.45rem;line-height:1;font-variant-numeric:tabular-nums;text-shadow:0 0 12px rgba(255,190,60,.55)}' +
    '.rw-track{position:relative;height:24px;margin:58px 6px 10px;border-radius:99px;background:rgba(255,255,255,.12);box-shadow:inset 0 2px 4px rgba(0,0,0,.5)}' +
    '.rw-fill{position:absolute;inset-block:0;inset-inline-start:0;border-radius:99px;background:linear-gradient(90deg,#FF7700,#FFB000,#FFE36E,#FFB000,#FF7700);background-size:220% 100%;animation:rwShine 2.2s linear infinite;transition:width .7s cubic-bezier(.3,1.2,.5,1);box-shadow:0 0 14px rgba(255,190,60,.7)}' +
    '@keyframes rwShine{to{background-position:-220% 0}}' +
    '.rw-run{position:absolute;bottom:14px;width:38px;height:52px;margin-inline-start:-19px;transition:inset-inline-start .7s cubic-bezier(.3,1.2,.5,1);z-index:2;pointer-events:none}' +
    '.rw-run img{width:100%;height:100%;object-fit:contain;object-position:bottom;filter:drop-shadow(0 2px 2px rgba(0,0,0,.5))}' +
    'html[dir="ltr"] .rw-run img,html:not([dir]) .rw-run img{transform:scaleX(-1)}' +
    '@keyframes rwHop{from{transform:translateY(0)}to{transform:translateY(-4px)}}.rw-run{animation:rwHop .45s ease-in-out infinite alternate}.cart{grid-template-columns:minmax(0,1fr)}#cartBody,.vd.up,.vd.rw{min-width:0}' +
    '.rw-m{position:absolute;top:50%;width:32px;height:32px;margin-inline-start:-16px;transform:translateY(-50%);border-radius:50%;background:#2A2F22;border:2px solid rgba(255,255,255,.35);display:grid;place-items:center;font-size:.8rem;z-index:1}' +
    '.rw-m.on{background:#3E8E41;border-color:#fff;box-shadow:0 0 10px rgba(110,220,110,.8)}' +
    '.rw-m small{position:absolute;top:30px;font-size:.62rem;font-weight:700;opacity:.8;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.rw-sub{margin-top:20px;font-size:.78rem;opacity:.85;display:flex;justify-content:space-between;gap:8px}' +
    '.rw-pop{position:absolute;inset:0;display:grid;place-items:center;background:rgba(22,25,15,.88);z-index:5;pointer-events:none;animation:rwFade 2.6s ease forwards}' +
    '.rw-pop b{font-family:var(--display,inherit);font-size:4.2rem;line-height:1;color:#FFC14D;text-shadow:0 0 22px rgba(255,190,60,.9);animation:rwBoom 1.1s cubic-bezier(.3,1.6,.5,1) both}' +
    '.rw-pop span{display:block;text-align:center;font-weight:800;font-size:1rem;margin-top:4px;animation:rwUp .5s .8s both}' +
    '@keyframes rwBoom{0%{transform:scale(.2);opacity:0}55%{transform:scale(1.35);opacity:1}100%{transform:scale(1)}}' +
    '@keyframes rwUp{from{transform:translateY(14px);opacity:0}to{transform:none;opacity:1}}' +
    '@keyframes rwFade{0%,80%{opacity:1}100%{opacity:0}}' +
    '.rw-cf{position:absolute;width:7px;height:11px;top:-12px;border-radius:2px;z-index:6;animation:rwFall 1.6s ease-in forwards}' +
    '@keyframes rwFall{to{transform:translateY(190px) rotate(540deg);opacity:0}}' +
    '.rw-gift{display:flex;gap:6px;align-items:center;color:#3E8E41;font-weight:700;font-size:.88rem}' +
    '.up{margin-top:6px;border:1px dashed var(--orange,#FF7700);border-radius:16px;padding:10px}' +
    '.up h4{margin:0 0 8px;font-size:.92rem}.up h4 b{color:var(--orange-deep,#E86A00)}' +
    '.up-row{display:flex;gap:8px;overflow-x:auto;padding-bottom:4px;scroll-snap-type:x mandatory}' +
    '.up-it{flex:0 0 112px;scroll-snap-align:start;background:var(--surface,#fff);border:1px solid var(--line,rgba(0,0,0,.12));border-radius:14px;overflow:hidden;display:grid}' +
    '.up-it img,.up-it .ph{width:100%;aspect-ratio:1;object-fit:cover;background:var(--sunk,#eee)}' +
    '.up-it div{padding:6px;display:grid;gap:3px;font-size:.74rem;font-weight:600;line-height:1.25}' +
    '.up-it s{opacity:.55;font-weight:500}.up-it em{font-style:normal;color:#3E8E41;font-weight:800}' +
    '.up-it button{margin:0 6px 6px;background:var(--orange,#FF7700);color:#fff;font-weight:800;border-radius:10px;padding:5px;font-size:.78rem}' +
    '@media (prefers-reduced-motion:reduce){.rw *{animation:none!important;transition:none!important}}';
  document.head.appendChild(RWCSS);

  var MENU = null, prevGoods = null;
  function loadMenu() {
    if (MENU) return Promise.resolve(MENU);
    return (window.__lcvMenuP || (window.__lcvMenuP = fetch(SB + '/rest/v1/rpc/vacuum_menu', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.json(); }).then(function (d) { return { data: d, error: Array.isArray(d) ? null : d }; }).catch(function (e) { window.__lcvMenuP = null; return { data: null, error: e }; }))).then(function (r) { MENU = Array.isArray(r && r.data) ? r.data : []; return MENU; }).catch(function () { MENU = []; return MENU; });
  }
  loadMenu().then(function () { lastKey = ''; refresh(); });
  function pickup() { try { var f = JSON.parse(localStorage.getItem('lcv-form') || '{}'); return f.fulfil === 'pickup'; } catch (e) { return false; } }
  function thumb(p) { return p ? (/^https?:/.test(p) ? p : SB + '/storage/v1/render/image/public/dish-photos/' + p.split('/').map(encodeURIComponent).join('/') + '?width=240&height=240&resize=cover&quality=65') : ''; }
  function confetti(box) {
    var cols = ['#FF7700', '#FFC14D', '#3E8E41', '#fff', '#E86A00'];
    for (var i = 0; i < 26; i++) {
      var c = document.createElement('i'); c.className = 'rw-cf';
      c.style.left = Math.random() * 100 + '%'; c.style.background = cols[i % cols.length]; c.style.animationDelay = Math.random() * .4 + 's';
      box.appendChild(c); setTimeout(function (x) { return function () { x.remove(); }; }(c), 2300);
    }
  }
  // meal-based rewards (free delivery / gifts by number of meals); KD tiers are shown as a line under the bar
  function nMeals(Q) { return Number(Q.all_meals != null ? Q.all_meals : Q.meals) || 0; }
  function rewardsMealsHtml(Q, rw) {
    var n = nMeals(Q), fdm = Number(rw.free_delivery_meals || 0), g = Number(Q.goods || 0);
    var marks = [], kdT = [];
    (rw.tiers || []).forEach(function (t) {
      if (t.meals != null) marks.push({ at: Number(t.meals), ic: '🎁', t: T('هدية', 'Gift'), names: t.names });
      else if (t.at != null) kdT.push({ at: Number(t.at), names: t.names, count: t.count });
    });
    if (fdm > 0) marks.push({ at: fdm, ic: '🚚', t: T('توصيل مجاني', 'Free delivery') });
    marks = marks.filter(function (m) { return m.at > 0; }).sort(function (a, b) { return a.at - b.at; });
    var end = Math.max(20, marks.length ? marks[marks.length - 1].at + 5 : 20);
    var pos = function (v) { return Math.max(0, Math.min(100, v / end * 100)); };
    var nextM = marks.filter(function (m) { return n < m.at; })[0];
    var left = nextM ? nextM.at - n : 0;
    var title = !nextM ? T('🎉 وصلت للتوصيل المجاني والهدية!', '🎉 Free delivery and gift unlocked!')
      : '<span>' + nextM.ic + '</span><span>' + T('باقي <b>' + left + ' ' + (left === 1 ? 'وجبة' : left === 2 ? 'وجبتين' : left <= 10 ? 'وجبات' : 'وجبة') + '</b> وتاخذ ', '<b>' + left + ' more meal' + (left === 1 ? '' : 's') + '</b> for ') +
        (nextM.names && nextM.names.length ? esc(nextM.names.join(T('، ', ', '))) + T(' هدية', ' free') : nextM.t) + '</span>';
    var nk = kdT.filter(function (t) { return g < t.at; })[0];
    var kdLine = nk ? '<div class="rw-sub"><span>🎁 ' + T('باقي <b class="num">' + kd(nk.at - g) + '</b> د.ك وتاخذ ', '<b class="num">' + kd(nk.at - g) + '</b> KD more for ') + esc((nk.names || []).join(T('، ', ', '))) + '</span></div>' : '';
    return '<div class="rw-t">' + title + '</div>' +
      '<div class="rw-track"><div class="rw-fill" style="width:' + pos(n) + '%"></div>' +
      marks.map(function (m) { return '<span class="rw-m' + (n >= m.at ? ' on' : '') + '" style="inset-inline-start:' + pos(m.at) + '%">' + (n >= m.at ? '✓' : m.ic.slice(0, 2)) + '<small>' + m.at + '</small></span>'; }).join('') +
      '<span class="rw-run" style="inset-inline-start:' + pos(n) + '%"><img alt="" src="' + P + (window.VB_MAN || 'vac-man-pouch-b') + '.webp"></span></div>' +
      '<div class="rw-sub"><span>' + T('عدد الوجبات', 'Meals') + ' <b class="num">' + n + '</b></span><span>' + (Number(Q.delivery_fee) > 0 ? T('التوصيل ', 'Delivery ') + kd(Q.delivery_fee) : T('🚚 التوصيل مجاني', '🚚 Free delivery')) + '</span></div>' + kdLine;
  }
  function rewardsHtml(Q, rw) {
    if (rw.free_delivery_meals != null) return rewardsMealsHtml(Q, rw);
    var g = Number(Q.goods || 0), fd = Number(rw.free_delivery_at || 0), end = Math.max(Number(rw.bar_end || 40), 1);
    var marks = [{ at: fd, ic: '🚚', t: T('توصيل مجاني', 'Free delivery') }].concat((rw.tiers || []).map(function (t, i) {
      return { at: Number(t.at), ic: i ? '🎁🎁' : '🎁', t: T(t.count > 1 ? t.count + ' هدايا' : 'هدية', t.count > 1 ? t.count + ' gifts' : 'Gift'), names: t.names };
    })).filter(function (m) { return m.at > 0; });
    var pos = function (v) { return Math.max(0, Math.min(100, v / end * 100)); };
    var nextM = marks.filter(function (m) { return g < m.at; })[0];
    var title = !nextM ? T('🎉 وصلت لكل الجوايز!', '🎉 You unlocked every reward!')
      : '<span>' + nextM.ic + '</span><span>' + T('باقي <b>' + kd(nextM.at - g) + ' د.ك</b> وياخذ ', '<b>' + kd(nextM.at - g) + ' KD</b> more for ') + (nextM.names && nextM.names.length ? esc(nextM.names.join(T('، ', ', '))) + T(' هدية', ' free') : nextM.t) + '</span>';
    return '<div class="rw-t">' + title + '</div>' +
      '<div class="rw-track"><div class="rw-fill" style="width:' + pos(g) + '%"></div>' +
      marks.map(function (m) { return '<span class="rw-m' + (g >= m.at ? ' on' : '') + '" style="inset-inline-start:' + pos(m.at) + '%">' + (g >= m.at ? '✓' : m.ic.slice(0, 2)) + '<small>' + Math.round(m.at) + '</small></span>'; }).join('') +
      '<span class="rw-run" style="inset-inline-start:' + pos(g) + '%"><img alt="" src="' + P + (window.VB_MAN || 'vac-man-pouch-b') + '.webp"></span></div>' +
      '<div class="rw-sub"><span>' + T('مجموع طلبك', 'Your order') + ' <b class="num">' + kd(g) + '</b></span><span>' + (Number(Q.delivery_fee) > 0 ? T('التوصيل ', 'Delivery ') + kd(Q.delivery_fee) : T('🚚 التوصيل مجاني', '🚚 Free delivery')) + '</span></div>';
  }
  function upsellHtml(Q, rw) {
    var pct = Number(rw.upsell_pct || 0); if (!pct || !MENU || (Q.all_meals != null ? Number(Q.all_meals) : Q.meals) < 1) return '';
    var cats = rw.upsell_cats || ['sweets'], inCart = {};
    (Q.lines || []).forEach(function (l) { inCart[l.recipe_id] = l.qty; });
    var list = MENU.filter(function (m) { return cats.indexOf(m.cat) >= 0; }).slice(0, 10); if (!list.length) return '';
    return '<div class="vd up"><h4>' + T('🍫 خذها ويا طلبك <b>بسعر خاص</b>', '🍫 With your order: <b>special price</b>') + '</h4><div class="up-row">' + list.map(function (m) {
      var u = Math.ceil(Number(m.price) * (1 - pct / 100) * 1000 - 1e-6) / 1000, img = thumb(m.image_path);
      return '<div class="up-it">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<span class="ph"></span>') +
        '<div><span>' + esc(T(m.name_ar, m.name_en)) + '</span><span class="num"><s>' + kd(m.price) + '</s> <em>' + kd(u) + '</em></span></div>' +
        '<button type="button" data-inc="' + m.id + '">' + (inCart[m.id] ? '＋ ' + T('واحد ثاني', 'One more') + ' (' + inCart[m.id] + ')' : T('أضف', 'Add')) + '</button></div>';
    }).join('') + '</div></div>';
  }
  function paintRewards(Q) {
    var sum = body.querySelector('.sum'); if (!sum || !Q || !Q.rewards) return;
    var rw = Q.rewards;
    // delivery row
    [].forEach.call(sum.children, function (row) {
      var s = row.querySelectorAll('span'); if (s.length < 2) return;
      if (/التوصيل|Delivery/.test(s[0].textContent)) s[1].textContent = Number(Q.delivery_fee) > 0 ? kd(Q.delivery_fee) + ' ' + T('د.ك', 'KD') : T('مجاني', 'Free');
    });
    // gifts rows
    (Q.gifts || []).forEach(function (g) {
      var row = document.createElement('div'); row.className = 'vd rw-gift';
      row.innerHTML = '<span>🎁 ' + T('هدية: ', 'Gift: ') + esc(T(g.name_ar, g.name_en)) + '</span><span class="num" style="margin-inline-start:auto">' + T('مجاناً', 'Free') + '</span>';
      sum.insertBefore(row, sum.querySelector('.tot'));
    });
    var tot = sum.querySelector('.tot .num'), total = Number(Q.total);
    if (tot && (Number(Q.discount) > 0 || Number(Q.delivery_fee) > 0)) tot.innerHTML = (Number(Q.discount) > 0 ? '<span class="vd vd-old">' + kd(Number(Q.subtotal) + Number(Q.delivery_fee)) + '</span> ' : '') + kd(total) + ' ' + T('د.ك', 'KD');
    var bt = document.getElementById('barT'); if (bt) bt.textContent = kd(total) + ' ' + T('د.ك', 'KD');
    // meal count from the server (same count as the offer, gifts and free delivery), so the cart never shows two different numbers
    var bn = document.getElementById('barN'); if (bn) bn.textContent = nMeals(Q);
    [].forEach.call(sum.children, function (row) { var s = row.querySelectorAll('span'); if (s.length >= 2 && /عدد الوجبات|Meals/.test(s[0].textContent)) s[1].textContent = nMeals(Q); });
    var send = document.getElementById('send'); if (send) { var sn = send.querySelector('.num'); if (sn) sn.textContent = kd(total); }
    var box = document.createElement('div'); box.className = 'vd rw'; box.innerHTML = rewardsHtml(Q, rw);
    sum.parentNode.insertBefore(box, sum.nextSibling);
    var up = upsellHtml(Q, rw); if (up) box.insertAdjacentHTML('afterend', up);
    // celebration when a milestone is crossed
    var byM = rw.free_delivery_meals != null, g = byM ? nMeals(Q) : Number(Q.goods || 0), hit = null;
    if (prevGoods != null && g > prevGoods) [Number(byM ? rw.free_delivery_meals : rw.free_delivery_at || 0)].concat((rw.tiers || []).map(function (t) { return Number(byM ? t.meals : t.at); })).forEach(function (a) { if (a > 0 && prevGoods < a && g >= a) hit = a; });
    prevGoods = g;
    if (hit && !reduce) {
      var isFd = hit === Number(byM ? rw.free_delivery_meals : rw.free_delivery_at);
      var pop = document.createElement('div'); pop.className = 'rw-pop';
      pop.innerHTML = '<div><b class="num">' + Math.round(hit) + '</b><span>' + (isFd ? T('🚚 التوصيل صار مجاني!', '🚚 Delivery is now free!') : T('🎁 ربحت هدية!', '🎁 You won a gift!')) + '</span></div>';
      box.appendChild(pop); confetti(box); setTimeout(function () { pop.remove(); }, 2700);
      if (navigator.vibrate) try { navigator.vibrate([20, 40, 20]); } catch (e) {}
    }
  }

  /* ---------- deal banner: the mascots stack pouches while the price per meal drops ---------- */
  var P = '/images/mascots/';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var bcss = document.createElement('style');
  bcss.textContent =
    '.vdb{position:relative;margin-top:14px;border-radius:24px;overflow:hidden;background:#FF7700;color:#16190F;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);align-items:end;min-height:250px;isolation:isolate;cursor:pointer}' +
    '.vdb::before{content:"";position:absolute;inset:0;z-index:-1;background:radial-gradient(circle at 80% 20%,#FFB15C,transparent 55%),repeating-linear-gradient(135deg,rgba(255,255,255,.07) 0 18px,transparent 18px 36px)}' +
    '.vdb-t{padding:22px 24px;display:grid;gap:8px;align-self:center}' +
    '.vdb-k{width:max-content;max-width:100%;background:#16190F;color:#FF7700;font-weight:800;font-size:.8rem;border-radius:999px;padding:4px 12px}' +
    '.vdb h3{margin:0;font-family:var(--display,inherit);font-weight:400;font-size:clamp(1.6rem,4vw,2.5rem);line-height:1.05;color:#16190F}' +
    '.vdb h3 em{font-style:normal;color:#fff;text-shadow:0 2px 0 rgba(22,25,15,.25)}' +
    '.vdb p{margin:0;font-weight:600;max-width:42ch;opacity:.9}' +
'.vdb p.vdb-x{font-size:.8rem;opacity:.75}' +
    '.vdb-cta{width:max-content;background:#16190F;color:#fff;font-weight:800;border-radius:14px;padding:9px 16px;margin-top:4px}' +
    '.vdb-s{position:relative;height:250px;direction:ltr}' +
    '.vdb-st{position:absolute;bottom:0;left:50%;width:440px;height:250px;transform-origin:50% 100%}' +
    '.vdb-man{position:absolute;left:0;bottom:0;width:130px;height:200px;z-index:3}' +
    '.vdb-wo{position:absolute;right:-6px;bottom:0;width:124px;height:190px;z-index:3;opacity:0;transform:translateX(40px);transition:all .5s cubic-bezier(.2,.8,.2,1)}' +
    '.vdb-man img,.vdb-wo img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:bottom;transition:opacity .2s}' +
    '.vdb-man .a{transform:scaleX(-1)}' +
    '.vdb .alt{opacity:0}.vdb-end .vdb-man .a{opacity:0}.vdb-end .vdb-man .alt{opacity:1}.vdb-end .vdb-wo{opacity:1;transform:none}' +
    '.vdb-pile{position:absolute;left:128px;bottom:0;width:170px;height:150px}' +
    '.vdb-pile i{position:absolute;width:32px;height:22px;border-radius:6px;background:linear-gradient(90deg,#E0782A 0 55%,#F7F2E6 55%);box-shadow:inset 0 0 0 2px rgba(255,255,255,.6),0 2px 0 rgba(0,0,0,.18);opacity:0;transform:translateY(-120px) rotate(-12deg)}' +
    '.vdb-pile i.in{opacity:1;transform:none;transition:transform .42s cubic-bezier(.3,1.4,.5,1),opacity .1s}' +
    '.vdb-tag{position:absolute;left:150px;top:6px;background:#16190F;color:#fff;border-radius:16px;padding:8px 14px;text-align:center;min-width:128px;box-shadow:0 8px 18px -10px rgba(0,0,0,.6);z-index:4}' +
    '.vdb-tag small{display:block;font-size:.68rem;opacity:.75;font-weight:600}' +
    '.vdb-tag b{display:block;font-size:1.5rem;line-height:1.1;font-variant-numeric:tabular-nums}' +
    '.vdb-tag s{font-size:.75rem;opacity:.6}' +
    '.vdb-off{position:absolute;left:272px;top:0;background:#fff;color:#E86A00;font-weight:900;font-size:1.05rem;border-radius:50%;width:76px;height:76px;display:grid;place-items:center;transform:rotate(-12deg) scale(.6);opacity:0;transition:all .3s cubic-bezier(.3,1.6,.5,1);z-index:5;box-shadow:0 0 0 4px #16190F}' +
    '.vdb-off.on{opacity:1;transform:rotate(-12deg) scale(1)}.vdb-off>span{display:grid;line-height:1;text-align:center}.vdb-off small{font-size:.6rem;font-weight:800;white-space:nowrap}' +
    '.vdb-n{position:absolute;left:146px;top:74px;font-weight:900;font-size:.85rem;background:#fff;border-radius:999px;padding:2px 10px;z-index:4;font-variant-numeric:tabular-nums}' +
    '@media (max-width:760px){.vdb{grid-template-columns:1fr}.vdb-t{padding:18px 18px 0}.vdb-s{height:220px}}' +
    '@media (prefers-reduced-motion:reduce){.vdb *{transition:none!important}}';
  document.head.appendChild(bcss);

  async function banner(cfg) {
    var hero = document.querySelector('section.hero'); if (!hero || document.querySelector('.vdb')) return;
    var full = cfg.full, mx = Number(cfg.max_pct), B = Number(window.VB_BASE) || 1450, fullFree = freeAt(cfg, full);
    var b = document.createElement('section'); b.className = 'vdb'; b.setAttribute('aria-label', 'عرض الكمية');
    b.innerHTML = '<div class="vdb-t">' +
      '<span class="vdb-k"><span data-l="ar">عرض جديد 🔥</span><span data-l="en">New deal 🔥</span></span>' +
      '<h3><span data-l="ar">كل ما تزيد، <em>تاخذ ببلاش!</em></span><span data-l="en">Order more, <em>get meals free!</em></span></h3>' +
      '<p><span data-l="ar">كل ما تزيد وجبات بطلبك، تاخذ وجبات ببلاش. خذ ' + full + ' وجبة وادفع حق ' + (full - fullFree) + ' بس!</span>' +
         '<span data-l="en">The more meals you order, the more you get free. Take ' + full + ' meals, pay for ' + (full - fullFree) + '!</span></p>' +
'<p class="vdb-x"><span data-l="ar">العرض على كل الوجبات ما عدا الستيك ومجبوس اللحم وكرات اللحم بروتين (150 و200 جم)</span><span data-l="en">Applies to all meals except steak, meat majboos and protein-only meatballs (150 and 200 g)</span></p>' +
      '<span class="vdb-cta"><span data-l="ar">ابدأ طلبك ←</span><span data-l="en">Start your order →</span></span></div>' +
      '<div class="vdb-s"><div class="vdb-st">' +
        '<div class="vdb-man"><img class="a" alt="" src="' + P + (window.VB_MAN || 'vac-man-pouch-b') + '.webp"><img class="alt" alt="" src="' + P + 'vac-man-cheer.webp"></div>' +
        '<div class="vdb-pile"></div>' +
        '<div class="vdb-tag"><small><span data-l="ar">سعر الوجبة</span><span data-l="en">Per meal</span></small><b>' + (B / 1000).toFixed(3) + '</b><s>' + (B / 1000).toFixed(3) + '</s></div>' +
        '<div class="vdb-n">×1</div><div class="vdb-off"></div>' +
        '<div class="vdb-wo"><img alt="" src="' + P + 'vac-woman-plate.webp"></div>' +
      '</div></div>';
    hero.parentNode.insertBefore(b, hero.nextSibling);
    var st = b.querySelector('.vdb-st'), pile = b.querySelector('.vdb-pile'), tag = b.querySelector('.vdb-tag b'), old = b.querySelector('.vdb-tag s'),
        cnt = b.querySelector('.vdb-n'), off = b.querySelector('.vdb-off'), scene = b.querySelector('.vdb-s');
    old.style.visibility = 'hidden';
    function fit() { var s = Math.min(1, scene.clientWidth / 460, scene.clientHeight / 250); st.style.transform = 'translateX(-50%) scale(' + s + ')'; }
    fit(); addEventListener('resize', fit);
    if (window.ResizeObserver) try { new ResizeObserver(fit).observe(scene); } catch (e) {}
    // 15 pouches in a pyramid-ish stack: 5,4,3,2,1
    var pos = [], rows = [5, 4, 3, 2, 1], k = 0;
    rows.forEach(function (n, r) { for (var c = 0; c < n; c++) pos.push([c * 33 + r * 16.5, r * 23]); });
    pile.innerHTML = pos.map(function (p) { return '<i style="left:' + p[0] + 'px;bottom:' + p[1] + 'px"></i>'; }).join('');
    var ps = pile.querySelectorAll('i'), timers = [];
    function pct(n) { return n < cfg.start ? 0 : Math.min(mx, mx * (n - cfg.start + 1) / (full - cfg.start + 1)); }
    function show(n) {
      var p = pct(n), u = Math.ceil(B * (1 - p / 100) - 1e-9) / 1000;
      tag.textContent = u.toFixed(3); old.style.visibility = 'hidden';
      cnt.textContent = '×' + n;
      var fr = freeAt(cfg, n); off.innerHTML = '<span>' + fr + '<small><span data-l="ar">من كل ' + n + '</span><span data-l="en">of every ' + n + '</span></small><small><span data-l="ar">ببلاش</span><span data-l="en">free</span></small></span>'; off.classList.toggle('on', fr > 0);
    }
    function play() {
      timers.forEach(clearTimeout); timers = []; st.classList.remove('vdb-end');
      ps.forEach(function (x) { x.classList.remove('in'); }); show(1);
      var shown = Math.min(15, full);
      for (var i = 0; i < shown; i++) (function (i) {
        timers.push(setTimeout(function () { ps[i].classList.add('in'); show(Math.round((i + 1) * full / shown)); }, 400 + i * 380));
      })(i);
      timers.push(setTimeout(function () { st.classList.add('vdb-end'); }, 400 + shown * 380 + 200));
      timers.push(setTimeout(play, 400 + shown * 380 + 4200));
    }
    function still() { ps.forEach(function (x) { x.classList.add('in'); }); show(full); st.classList.add('vdb-end'); }
    b.tabIndex = 0; b.setAttribute('role', 'button');
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.click(); } });
    b.addEventListener('click', function () { var g = document.getElementById('grid'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    if (reduce) return still();
    var on = false;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting && !on) { on = true; play(); } else if (!e.isIntersecting && on) { on = false; timers.forEach(clearTimeout); still(); } }); }, { threshold: .4 }).observe(b);
    else play();
  }
  quote([]).then(function (c) { if (c && c.on && Number(c.max_pct) > 0) banner(c); }).catch(function () {});

  /* ---------- human check (Cloudflare Turnstile): when it needs the customer, show it as a clear centred card ---------- */
  var tcss = document.createElement('style');
  tcss.textContent =
    '#tsBox.vd-ts{top:50%!important;bottom:auto!important;transform:translate(-50%,-50%)!important;background:#fff;border-radius:20px;padding:44px 18px 18px;box-shadow:0 0 0 100vmax rgba(22,25,15,.55),0 20px 50px -20px rgba(0,0,0,.6)}' +
    '#tsBox.vd-ts::before{content:attr(data-t);position:absolute;top:14px;left:0;right:0;text-align:center;font-weight:700;font-size:.95rem;color:#16190F}';
  document.head.appendChild(tcss);
  function tsFix() {
    var b = document.getElementById('tsBox'); if (!b) return;
    var f = b.querySelector('iframe'), r = f && f.getBoundingClientRect();
    var show = !!(r && r.height > 20 && r.width > 50);
    b.classList.toggle('vd-ts', show);
    b.setAttribute('data-t', T('خطوة أمان سريعة: أكّد إنك مو روبوت', 'Quick security check: confirm you are human'));
  }
  new MutationObserver(tsFix).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  setInterval(tsFix, 800);
})();

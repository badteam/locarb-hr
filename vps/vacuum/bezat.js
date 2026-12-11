/* بيزات لوكارب (Bezat LoCarb) in the vacuum shop: balance + "use my points" at checkout, points of the order on the receipt.
   Everything is decided on the server (bezat_shop_wallet / bezat_shop_receipt / vacuum_place_order); this file only shows it.
   Balance is shown only with proof the buyer owns the phone: the receipt (order no + token) of an earlier paid/delivered order
   of that phone, kept on this device (lcv-last-order, or lcv-bz-proof once the server confirmed it).
   Customer wording: points and prices only (no percentages, no "discount"). */
(function () {
  if (window.__bzOn) return; window.__bzOn = true;
  var SB = 'https://kuvccaqlyyskuvwoykbs.supabase.co', KEY = 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_';
  var body = document.getElementById('cartBody'); if (!body) return;
  var ar = function () { return (document.documentElement.lang || 'ar') !== 'en'; };
  var T = function (a, e) { return ar() ? a : e; };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  var esc = function (x) { return String(x == null ? '' : x).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var norm = function (s) { var d = String(s || '').replace(/[٠-٩]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(c); }).replace(/[۰-۹]/g, function (c) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(c); }).replace(/\D/g, ''); d = d.slice(-8); return /^[24569]\d{7}$/.test(d) ? d : ''; };
  var get = function (k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  var put = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  async function rpc(fn, args) {
    try {
      var r = await fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }

  var css = document.createElement('style');
  css.textContent =
    '.bz{margin:10px 0;padding:12px 14px;border-radius:16px;background:linear-gradient(135deg,#FFF7E0,#FFEFD6);border:1px solid #F2C46B;font-size:.92rem;line-height:1.6;color:#3D2A0A}' +
    '.bz .bz-h{display:flex;align-items:center;gap:8px;font-weight:700}.bz .bz-h img{width:26px;height:26px}' +
    '.bz .bz-b{font-size:1.05rem;font-weight:800;color:#8A5A00}.bz small{display:block;color:#6E5A2E;font-size:.8rem;margin-top:2px}' +
    '.bz label.bz-t{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;padding:8px 10px;border-radius:12px;background:#fff;border:1px solid #F2C46B;font-weight:700;cursor:pointer;min-height:44px}' +
    '.bz label.bz-t input{width:22px;height:22px;accent-color:#E86A00;flex:none}' +
    '.bz .bz-pay{margin-top:6px;font-weight:700;color:#2C6A2F}' +
    '.bz-line{margin:8px 0 0;font-size:.85rem;font-weight:600;color:#8A5A00;display:flex;gap:6px;align-items:center}.bz-line img{width:20px;height:20px}' +
    '.bz-sl{margin-top:8px;padding:10px 12px 8px;border-radius:12px;background:#fff;border:1px solid #F2C46B}' +
    '.bz-slh{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap;font-weight:700}.bz-v{font-weight:600;color:#6E5A2E;font-size:.85rem}.bz-v b{font-size:1.05rem;color:#8A5A00}' +
    '.bz-sl input[type=range]{width:100%;height:30px;margin:6px 0 0;accent-color:#E86A00;cursor:pointer}' +
    '.bz-ends{display:flex;justify-content:space-between;font-size:.72rem;color:#6E5A2E}' +
    '#send.bz-on .num{display:none}#send .bz-num{font-variant-numeric:tabular-nums;direction:ltr;unicode-bidi:isolate}';
  document.head.appendChild(css);
  var ICON = '/my/icons/wallet.svg?v=1', PV = 0.001;

  var QB = null, W = null, WKEY = '', busy = false, USE = false, PTS = 0, SP = 0, SPD = null, QT = null, PROOF = null, timer = null, RC = {}, RCBUSY = {};

  function cartItems() {
    var c = get('lcv-cart-live') || {}, out = [];
    Object.keys(c).forEach(function (k) { var q = Number(c[k]); if (q > 0 && /^[0-9a-f-]{36}$/i.test(k)) out.push({ recipe_id: k, qty: q }); });
    return out.slice(0, 40);
  }
  function codeNow() { var i = document.getElementById('f-ref'); return i ? String(i.value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() : ''; }
  function phoneNow() { var i = document.getElementById('f-phone'); if (i) return norm(i.value); var f = get('lcv-form') || {}; return norm(f.phone); }
  function fulfilNow() { var r = document.querySelector('input[name="ful"]:checked'); return r && r.value === 'pickup' ? 'pickup' : 'delivery'; }
  function candidates(ph) {
    var out = [], lo = get('lcv-last-order'), bp = get('lcv-bz-proof');
    if (bp && bp.no && bp.token && (!bp.phone || bp.phone === ph)) out.push(bp);
    if (lo && lo.no && lo.token && (!lo.phone || norm(lo.phone) === ph) && !(bp && bp.no === lo.no)) out.unshift(lo);
    return out;
  }

  async function load() {
    if (QB === null) { QB = await rpc('bezat_qty_bonus_cfg', {}) || { on: false }; }
    var ph = phoneNow(), items = cartItems();
    var key = ph + '|' + JSON.stringify(items) + '|' + fulfilNow() + '|' + codeNow();
    if (key === WKEY || busy) return; busy = true; WKEY = key;
    var base = { phone: ph || null, items: items, fulfil: fulfilNow() }, w = null, used = null;
    var cs = ph ? candidates(ph) : [];
    for (var i = 0; i < cs.length && !(w && w.proof); i++) { w = await rpc('bezat_shop_wallet', { p: Object.assign({}, base, { no: cs[i].no, token: cs[i].token }) }); if (w && w.proof) used = cs[i]; }
    if (ph && !(w && w.proof)) {   // signed-in customer: the login proves the phone (ticket from the server)
      var at = await authTicket();
      if (at && at.token && norm(at.phone) === ph) { w = await rpc('bezat_shop_wallet', { p: Object.assign({}, base, { no: 'AUTH', token: at.token }) }); if (w && w.proof) used = { no: 'AUTH', token: at.token }; }
    }
    if (!w || !w.proof) w = await rpc('bezat_shop_wallet', { p: base }) || w;
    // 9/12 special price of a referral code (the server decides again when the order is placed)
    SP = 0; SPD = null; QT = null;
    var code = codeNow();
    if (code.length >= 4 && items.length) {
      var q = await rpc('vacuum_quote', { p: { items: items, fulfil: fulfilNow() } });
      if (q && q.total != null) {
        QT = Number(q.total);
        SPD = await rpc('bezat_ref_check', { p_code: code, p_phone: ph || null, p_goods: Number(q.total) - Number(q.delivery_fee || 0) });
        SP = SPD && SPD.ok ? Number(SPD.special_now || 0) : 0;
      }
    }
    busy = false;
    if (used) { PROOF = { no: used.no, token: used.token, phone: ph }; if (used.no !== 'AUTH') put('lcv-bz-proof', PROOF); } else PROOF = null;
    W = w; if (!(W && W.proof && W.use_points > 0) || SP > 0) { USE = false; PTS = 0; } else { PTS = Math.min(PTS, W.use_points); PTS -= PTS % 5; USE = PTS > 0; }
    paint();
    if (key !== (phoneNow() + '|' + JSON.stringify(cartItems()) + '|' + fulfilNow() + '|' + codeNow())) schedule();
  }
  var AT = null;
  async function authTicket() {
    if (AT && Date.now() - AT.at < 90 * 60000) return AT;
    try {
      var raw = JSON.parse(localStorage.getItem('lcv-auth') || 'null'), tok = raw && (raw.access_token || (raw.currentSession && raw.currentSession.access_token));
      if (!tok) return null;
      var r = await fetch(SB + '/rest/v1/rpc/bezat_shop_ticket', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: '{}' });
      var j = r.ok ? await r.json() : null; if (!j || !j.token) return null;
      AT = { token: j.token, phone: j.phone, at: Date.now() }; return AT;
    } catch (e) { return null; }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(load, 450); }

  function boxHtml() {
    if (!W || !W.on) return '';
    var h = '<div class="bz-h"><img src="' + ICON + '" alt="">' + T('بيزات لوكارب', 'LoCarb Bezat') + '</div>';
    if (W.proof) {
      h += '<div>' + T('رصيدك من البيزات: ', 'Your Bezat: ') + '<span class="bz-b num">' + W.balance + '</span> <small style="display:inline">(= <span class="num">' + kd(W.balance_kd) + '</span> ' + T('د.ك', 'KD') + ')</small></div>';
      if (SP > 0 && W.redeem_on && W.use_points > 0) {
        h += '<small>' + T('عندك سعر خاص بالكود بهالطلب، فما تقدر تستخدم بيزاتك فيه. تقدر تستخدمها بطلبك الياي.', 'This order has a special price from the code, so Bezat can\'t be used on it. Use them on your next order.') + '</small>';
      } else if (W.redeem_on && W.use_points > 0) {
        h += '<div class="bz-sl"><div class="bz-slh"><span>' + T('استخدم بيزاتك', 'Use your Bezat') + '</span><span class="bz-v"><b class="num" id="bzPts">0</b> ' + T('بيزة = ', 'Bezat = ') + '<b class="num" id="bzKd">0.000</b> ' + T('د.ك', 'KD') + '</span></div>' +
          '<input type="range" id="bzRange" min="0" max="' + W.use_points + '" step="5" value="0" aria-label="' + T('كم بيزة تبي تستخدم', 'How many Bezat to use') + '">' +
          '<div class="bz-ends"><span class="num">0</span><span>' + T('لين ', 'up to ') + '<span class="num">' + W.use_points + '</span></span></div></div>' +
          '<div class="bz-pay" id="bzPay" hidden></div>';
      } else if (W.redeem_on && W.balance > 0 && W.balance < W.min_redeem) {
        h += '<small>' + T('تقدر تستخدمها لما يوصل رصيدك ', 'You can use them from ') + '<span class="num">' + W.min_redeem + '</span> ' + T('بيزة.', 'Bezat.') + '</small>';
      }
    }
    var earn = USE && W.earn_if_use != null ? W.earn_if_use : W.earn;
    if (SP > 0 && Number(W.total) > 0) earn = Math.max(0, Math.floor(earn * (1 - SP / Number(W.total))));
    if (earn > 0) h += '<small>' + T('بهالطلب بتكسب ', 'This order earns ') + '<span class="num">' + earn + '</span> ' + T('بيزة تنضاف لرصيدك بعد الدفع أو الاستلام.', 'Bezat, added after payment or delivery.') + '</small>';
    if (!W.proof) h += '<small>' + T('سجّل دخولك عشان يبين رصيدك وتقدر تستخدمه، أو افتح رابط فاتورة طلب سابق من هالجهاز.', 'Sign in to see and use your balance, or open the receipt link of an earlier order on this device.') + '</small>';
    return h;
  }
  function val() { return Math.floor(PTS * PV * 200 + 1e-9) / 200; }
  function slide() {   // live: bezat -> KD while the slider moves (no rebuild, so the thumb keeps its place); writes only on change (the page watches DOM changes)
    var set = function (el, v, html) { if (!el) return; if (html) { if (el._h !== v) { el._h = v; el.innerHTML = v; } } else if (el.textContent !== String(v)) el.textContent = v; };
    set(document.getElementById('bzPts'), PTS); set(document.getElementById('bzKd'), kd(val()));
    var p = document.getElementById('bzPay');
    if (p) { if (p.hidden !== !(PTS > 0)) p.hidden = !(PTS > 0); if (PTS > 0) set(p, T('المطلوب بعد البيزات: ', 'To pay after Bezat: ') + '<span class="num">' + kd(Number(W.total) - val()) + '</span> ' + T('د.ك', 'KD'), true); }
    var send = document.getElementById('send');
    if (send && (W || SP > 0)) {
      var on = SP > 0 || (W && PTS > 0 && W.proof && W.use_points > 0), bn = send.querySelector('.bz-num');
      if (send.classList.contains('bz-on') !== !!on) send.classList.toggle('bz-on', !!on);
      if (on) { if (!bn) { bn = document.createElement('span'); bn.className = 'bz-num'; send.appendChild(bn); } set(bn, kd(SP > 0 ? Number(W && W.total != null ? W.total : QT) - SP : Number(W.total) - val())); }
      else if (bn) bn.remove();
    }
  }
  function spLine() {   // under the code box: what the code gives in this order
    var m = document.getElementById('ref-msg'); if (!m) return;
    var el = document.getElementById('ref-sp');
    var h = '';
    if (SPD && SPD.ok && Number(SPD.special_kd) > 0) {
      if (SP > 0) h = T('سعر خاص بكود ', 'Special price with code ') + '<b dir="ltr">' + esc(codeNow()) + '</b>: ' + T('ينقص ', '') + '<span class="num">' + kd(SP) + '</span> ' + T('د.ك من طلبك.', 'KD off your order.');
      else if (SPD.special_why === 'min') h = T('السعر الخاص بهالكود لطلب من ', 'The special price of this code is for orders from ') + '<span class="num">' + kd(SPD.special_min_kd) + '</span> ' + T('د.ك وفوق.', 'KD.');
      else if (SPD.special_why === 'once' || SPD.special_why === 'not_new') h = T('السعر الخاص بهالكود للعملاء الجدد، مرة وحدة.', 'The special price of this code is for new customers, once.');
      else if (SPD.special_why === 'ended' || SPD.special_why === 'used_up') h = T('السعر الخاص بهالكود خلص.', 'The special price of this code has ended.');
    }
    if (!h) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'ref-sp'; el.className = 'small'; el.style.cssText = 'margin-top:4px;font-weight:700;color:#8A5A00'; m.insertAdjacentElement('afterend', el); }
    if (el._h !== h) { el._h = h; el.innerHTML = h; }
  }
  function paint() {
    // cart step: one line under the totals
    var next = document.getElementById('next'), sum = body.querySelector('.sum');
    var line = body.querySelector('.bz-line');
    if (next && sum && W && W.on && W.earn > 0) {
      var html = '<img src="' + ICON + '" alt=""><span>' + T('بهالطلب بتكسب ', 'This order earns ') + '<span class="num">' + W.earn + '</span> ' + T('بيزة', 'Bezat') + '</span>';
      if (!line) { line = document.createElement('div'); line.className = 'bz-line'; sum.insertAdjacentElement('afterend', line); }
      if (line._h !== html) { line._h = html; line.innerHTML = html; }
    } else if (line && !next) line.remove();
    // 9/12 quantity gift: bezat for the next order
    var qline = body.querySelector('.bz-qb');
    if (next && sum && QB && QB.on) {
      var meals = cartItems().reduce(function (a, x) { return a + Number(x.qty || 0); }, 0), qh = '';
      var pts = Number(QB.points || 0).toLocaleString('en-US'), kdv = kd(Number(QB.points || 0) * Number(QB.point_value_kd || 0.001));
      if (meals >= QB.meals) qh = T('ومعاه هدية <span class="num">' + pts + '</span> بيزة (<span class="num">' + kdv + '</span> د.ك) لطلبك الياي، صالحة ' + QB.days + ' يوم.', 'Plus a gift of <span class="num">' + pts + '</span> Bezat (<span class="num">' + kdv + '</span> KD) for your next order, valid ' + QB.days + ' days.');
      else if (meals >= QB.meals - 5) qh = T('زيد <span class="num">' + (QB.meals - meals) + '</span> وجبات وتاخذ هدية <span class="num">' + pts + '</span> بيزة لطلبك الياي.', 'Add <span class="num">' + (QB.meals - meals) + '</span> more meals for a gift of <span class="num">' + pts + '</span> Bezat for your next order.');
      if (qh) {
        if (!qline) { qline = document.createElement('div'); qline.className = 'bz-line bz-qb'; (body.querySelector('.bz-line:not(.bz-qb)') || sum).insertAdjacentElement('afterend', qline); }
        var qhh = '<img src="' + ICON + '" alt=""><span>' + qh + '</span>';
        if (qline._h !== qhh) { qline._h = qhh; qline.innerHTML = qhh; }
      } else if (qline) qline.remove();
    } else if (qline) qline.remove();
    // checkout form: the wallet box above the error line / send button
    var form = document.getElementById('co'), err = document.getElementById('err'), box = document.getElementById('bzBox');
    if (form && err) {
      var bh = boxHtml();
      if (!bh) { if (box) box.remove(); }
      else {
        if (!box) { box = document.createElement('div'); box.id = 'bzBox'; box.className = 'bz'; err.parentNode.insertBefore(box, err); }
        if (box._h !== bh) { box._h = bh; box.innerHTML = bh; }
        var rg = document.getElementById('bzRange'); if (rg) { if (Number(rg.value) !== PTS) rg.value = PTS; rg.oninput = function () { PTS = Number(rg.value) || 0; USE = PTS > 0; slide(); }; slide(); }
      }
      slide(); spLine();
      // 9/12: the code box sits right above the Bezat box / pay button, where people look before paying
      var rb = form.querySelector('.refbox'), anchor = document.getElementById('bzBox') || err;
      if (rb && anchor && rb.nextElementSibling !== anchor) anchor.parentNode.insertBefore(rb, anchor);
    }
    receipt();
  }

  // receipt / done screen
  async function receipt() {
    var d = body.querySelector('.done'); if (!d) return;
    var noEl = d.querySelector('.no'); if (!noEl) return;
    var no = (noEl.textContent || '').trim(), lo = get('lcv-last-order');
    if (!lo || lo.no !== no || !lo.token) return;
    var have = d.querySelector('.bz');
    if (RC[no] && have && have.getAttribute('data-no') === no && Date.now() - RC[no].at < 15000) return;
    if (!RC[no] || Date.now() - RC[no].at > 15000) {
      if (RCBUSY[no]) return; RCBUSY[no] = true;
      var r = await rpc('bezat_shop_receipt', { p_no: no, p_token: lo.token });
      RCBUSY[no] = false; RC[no] = { at: Date.now(), r: r };
      if (r && (r.earned > 0 || r.gift > 0)) put('lcv-bz-proof', { no: no, token: lo.token, phone: norm(lo.phone) || null });
    }
    var x = RC[no].r; d = body.querySelector('.done'); if (!d || !x || !x.on || x.cancelled) return;
    var h = '<div class="bz-h"><img src="' + ICON + '" alt="">' + T('بيزات لوكارب', 'LoCarb Bezat') + '</div>';
    var got = (x.earned || 0) + (x.gift || 0);
    if (got > 0) h += '<div>' + T('بيزات هالطلب: ', 'Bezat from this order: ') + '<span class="bz-b num">+' + got + '</span>' + (x.gift > 0 ? '<small>' + T('منها ', 'including ') + '<span class="num">' + x.gift + '</span> ' + T('هدية أول طلب', 'first-order gift') + '</small>' : '') + '</div>';
    else if (x.pending > 0) h += '<div>' + T('هالطلب يعطيك ', 'This order gives you ') + '<span class="bz-b num">' + x.pending + '</span> ' + T('بيزة', 'Bezat') + ' (= <span class="num">' + kd(x.pending * PV) + '</span> ' + T('د.ك', 'KD') + ')</div>' +
      '<small>' + T('تنضاف لرصيدك أول ما يوصلك الطلب.', 'They are added to your balance once your order is delivered.') + '</small>';
    if (x.redeemed > 0) h += '<small>' + T('استخدمت ', 'You used ') + '<span class="num">' + x.redeemed + '</span> ' + T('بيزة بقيمة ', 'Bezat worth ') + '<span class="num">' + kd(x.redeemed_kd) + '</span> ' + T('د.ك', 'KD') + '</small>';
    var after2 = (x.balance || 0) + (got > 0 ? 0 : (x.pending || 0));
    if (got <= 0 && x.pending > 0) h += '<small>' + T('رصيدك قبل هالطلب: ', 'Your balance before this order: ') + '<span class="num">' + x.balance + '</span> ' + T('بيزة، وبعد التوصيل يصير ', 'Bezat; after delivery it becomes ') + '<span class="num">' + after2 + '</span> ' + T('بيزة', 'Bezat') + ' (= <span class="num">' + kd(after2 * PV) + '</span> ' + T('د.ك', 'KD') + ')</small>';
    else h += '<small>' + T('رصيدك الحين: ', 'Your balance now: ') + '<span class="num">' + x.balance + '</span> ' + T('بيزة', 'Bezat') + ' (= <span class="num">' + kd(x.balance_kd) + '</span> ' + T('د.ك', 'KD') + ')</small>';
    h += '<small>' + T('كل بيزة تسوى 1 فلس. لما يوصل رصيدك ', 'Each Bezat is worth 1 fils. Once you reach ') + '<span class="num">500</span> ' + T('بيزة وفوق، تقدر تستخدمها بطلبك الياي من لوكارب وتنقص من سعره. اختار «استخدم بيزاتي» وقت الدفع.', 'Bezat or more, use them on your next LoCarb order to lower its price: tick "Use my Bezat" at checkout.') + '</small>';
    var box = d.querySelector('.bz');
    if (!box) { box = document.createElement('div'); box.className = 'bz'; var after = d.querySelector('.no'); after.insertAdjacentElement('afterend', box); }
    box.setAttribute('data-no', no);
    if (box._h !== h) { box._h = h; box.innerHTML = h; }
  }

  // what vacuum_place_order receives: only "use" + the proof; the buyer picks how many on the slider, the server checks and caps it
  window.BZ = { use: function () { var ph = phoneNow(); return USE && PTS > 0 && W && W.proof && W.use_points > 0 && PROOF && PROOF.phone === ph ? { use: true, points: PTS, no: PROOF.no, token: PROOF.token } : null; } };

  var obs = new MutationObserver(function () { paint(); if (document.getElementById('co') || document.getElementById('next')) schedule(); });
  obs.observe(body, { childList: true, subtree: true });
  document.addEventListener('input', function (e) { if (e.target && e.target.id === 'f-phone') { USE = false; schedule(); } });
  document.addEventListener('change', function (e) { if (e.target && (e.target.name === 'ful' || e.target.id === 'f-ref')) schedule(); });
  schedule();
})();

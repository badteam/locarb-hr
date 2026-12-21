/* الفاكيوم: حالة الدفع لكل طلب + زر "✓ تم الدفع" + "تراجع" للمالك.
   Shared by the orders board, the orders history and the sales report. Needs window.supabase (portal session).
   VacPay.state(o)  -> code ('online','paid_knet_door','paid_cash','paid_restaurant','paid_link','link_unopened','link_opened','knet_due','cash_due','cancel')
   VacPay.badge(o)  -> html badge     VacPay.btn(o) -> html "✓ تم الدفع" button (staff with vacuum_orders)
   VacPay.markPaid(o, done) / VacPay.undo(o, done) open the dialogs. */
(function () {
  if (window.VacPay) return;
  var sb = window.__lcSb || (window.supabase && window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } }));
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  var PMN = { knet: 'كي نت', apple_pay: 'Apple Pay', card: 'بطاقة' };
  var LABEL = {
    online: ['ok', '✓ مدفوع أونلاين'],
    paid_knet_door: ['ok', 'كي نت عند الاستلام · تم التحصيل'],
    paid_cash: ['ok', 'كاش · تم التحصيل'],
    paid_restaurant: ['ok', 'مدفوع بالمطعم'],
    paid_link: ['ok', 'مدفوع بالرابط · تأكيد يدوي'],
    link_unopened: ['wait', 'رابط الدفع ما انفتح'],
    link_opened: ['bad', 'انفتح الرابط وما دفع'],
    knet_due: ['wait', 'كي نت عند الاستلام · لم يُحصّل'],
    cash_due: ['wait', 'كاش · لم يُحصّل'],
    cancel: ['bad', 'ملغي']
  };
  var METHODS = [['knet_door', '💳 كي نت عند الباب'], ['cash', '💵 كاش'], ['restaurant', '🏪 دفع بالمطعم'], ['link', '🔗 دفع بالرابط']];
  var METHOD_NAME = { knet_door: 'كي نت عند الباب', cash: 'كاش', restaurant: 'بالمطعم', link: 'بالرابط' };
  var ME = null, meP = null;
  // 21 Dec 2026: amounts only for owners and roles with 'see_money'. The page may set window.__vacMoney first (orders board).
  function money() { return ME ? !!ME.money : window.__vacMoney === true; }

  function state(o) {
    if (o.state) return o.state;
    if (o.pay_status === 'paid') return o.paid_method ? 'paid_' + o.paid_method : 'online';
    if (o.status === 'cancel') return 'cancel';
    if (o.pay === 'tap' || o.pay === 'link') return o.tap_charge_id ? 'link_opened' : 'link_unopened';
    return o.pay === 'knet' ? 'knet_due' : 'cash_due';
  }
  function isPaid(o) { var s = state(o); return s === 'online' || s.indexOf('paid_') === 0; }
  function badge(o) {
    var s = state(o), l = LABEL[s] || ['wait', s], extra = '';
    if (s === 'online' && PMN[o.pay_method]) extra = ' · ' + PMN[o.pay_method];
    if ((s === 'knet_due' || s === 'cash_due') && o.tap_charge_id) extra = ' · فتح رابط الدفع وما كمّل';
    return '<span class="pb ' + l[0] + ' vpb" data-state="' + s + '">' + l[1] + extra + '</span>';
  }
  // text on the kitchen/driver board card
  function boardText(o) {
    return badge(o) + (isPaid(o) ? ' لا تاخذ فلوس' : state(o) === 'cancel' ? '' : money() ? ' · حصّل <b class="num">' + kd(o.total) + '</b>' : ' · حصّل المبلغ');
  }
  function me() {
    if (ME) return Promise.resolve(ME);
    if (!meP) meP = sb.rpc('my_portal').then(function (r) {
      var d = r.data || {}; ME = { owner: !!d.is_owner, perms: d.perms || [], money: !!d.is_owner || d.see_money === true };
      ME.orders = ME.owner || (d.apps || []).some(function (a) { return a.key === 'vacuum'; });
      return ME;
    }, function () { meP = null; return { owner: false, orders: false, money: false }; });
    return meP;
  }
  me();
  function btn(o) {
    if (ME && !ME.orders) return '';
    if (isPaid(o) || o.status === 'cancel') return (ME && ME.owner && /^paid_/.test(state(o))) ? '<button type="button" class="vp-undo" data-vundo="' + o.id + '" title="للمالك بس">تراجع</button>' : '';
    return '<button type="button" class="vp-btn" data-vpay="' + o.id + '">✓ تم الدفع</button>';
  }

  /* ---------- dialog ---------- */
  var css = document.createElement('style');
  css.textContent =
    '.vp-btn{border:1px solid var(--leaf,#3E8E41);color:var(--leaf,#3E8E41);background:#fff;border-radius:12px;padding:8px 12px;font-weight:700;font-size:.85rem;white-space:nowrap;cursor:pointer;font-family:inherit}' +
    '.vp-undo{border:1px dashed var(--danger,#B3261E);color:var(--danger,#B3261E);background:#fff;border-radius:12px;padding:6px 10px;font-size:.8rem;font-weight:600;cursor:pointer;font-family:inherit}' +
    '.pb{display:inline-block;font-size:.78rem;font-weight:700;border-radius:8px;padding:1px 8px}.pb.ok{background:#DDEBD3;color:#3E8E41}.pb.wait{background:rgba(224,161,0,.18);color:#8A6200}.pb.bad{background:rgba(179,38,30,.10);color:#B3261E}' +
    '.vp-ov{position:fixed;inset:0;background:rgba(22,25,15,.55);z-index:80;display:grid;place-items:center;padding:16px}' +
    '.vp-dlg{background:#fff;border-radius:20px;padding:18px;max-width:420px;width:100%;display:grid;gap:12px;font-family:inherit;color:#16190F;box-shadow:0 20px 60px rgba(0,0,0,.3)}' +
    '.vp-dlg h3{margin:0;font-size:1.2rem}.vp-dlg p{margin:0;color:#5C6352;font-size:.9rem}.vp-m{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '.vp-m button{border:2px solid rgba(22,25,15,.12);background:#F4F6EE;border-radius:14px;padding:14px 8px;font-weight:700;font-size:1rem;cursor:pointer;font-family:inherit}' +
    '.vp-m button.on{border-color:#3E8E41;background:#DDEBD3}.vp-dlg input{font:inherit;border:1px solid rgba(22,25,15,.15);border-radius:10px;padding:9px 11px}' +
    '.vp-act{display:flex;gap:8px}.vp-act button{flex:1;border-radius:12px;padding:12px;font-weight:700;cursor:pointer;font-family:inherit;border:0}' +
    '.vp-ok{background:#3E8E41;color:#fff}.vp-ok:disabled{opacity:.45}.vp-no{background:#E9EDE1;color:#16190F}.vp-err{color:#B3261E;font-weight:600;font-size:.88rem}';
  document.head.appendChild(css);

  var ERR = { not_allowed: 'ما عندك صلاحية تسجيل الدفع', already_paid: 'الطلب مدفوع من قبل', cancelled: 'الطلب ملغي', owner_only: 'التراجع للمالك بس',
    online_paid: 'هذا مدفوع أونلاين عن طريق Tap، ما ينلغى من هني. الاسترجاع من لوحة Tap.', not_paid: 'الطلب مو مدفوع', bad_method: 'اختار طريقة الدفع' };
  function errText(e) { var m = String((e && e.message) || e || '').trim(); return ERR[m] || m || 'صار خطأ، حاول مرة ثانية'; }
  function close(ov) { if (ov && ov.parentNode) ov.parentNode.removeChild(ov); }
  function dialog(html) {
    var ov = document.createElement('div'); ov.className = 'vp-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = '<div class="vp-dlg" dir="rtl">' + html + '</div>';
    ov.addEventListener('click', function (e) { if (e.target === ov) close(ov); });
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(ov); document.removeEventListener('keydown', k); } });
    document.body.appendChild(ov); return ov;
  }
  function markPaid(o, done) {
    var sel = o.pay === 'knet' ? 'knet_door' : o.pay === 'cash' ? 'cash' : o.fulfil === 'pickup' ? 'restaurant' : null;
    var ov = dialog('<h3>✓ تم الدفع · الطلب <span class="num">' + esc(o.no) + '</span></h3><p>' + (money() ? 'المبلغ <b class="num">' + kd(o.total) + '</b> د.ك · ' : '') + esc(o.customer_name || '') + '</p>' +
      '<p>كيف دفع العميل؟</p><div class="vp-m">' + METHODS.map(function (m) { return '<button type="button" data-m="' + m[0] + '"' + (m[0] === sel ? ' class="on"' : '') + '>' + m[1] + '</button>'; }).join('') + '</div>' +
      '<input type="text" maxlength="200" placeholder="ملاحظة (اختياري): رقم إيصال الكي نت مثلاً" id="vpNote">' +
      '<div class="vp-err" id="vpErr" hidden></div><div class="vp-act"><button type="button" class="vp-ok" id="vpOk"' + (sel ? '' : ' disabled') + '>تأكيد</button><button type="button" class="vp-no" id="vpNo">رجوع</button></div>');
    ov.querySelector('.vp-m').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-m]'); if (!b) return; sel = b.dataset.m;
      [].forEach.call(ov.querySelectorAll('.vp-m button'), function (x) { x.classList.toggle('on', x === b); });
      ov.querySelector('#vpOk').disabled = false;
    });
    ov.querySelector('#vpNo').onclick = function () { close(ov); };
    ov.querySelector('#vpOk').onclick = async function () {
      var b = this; if (!sel) return; b.disabled = true; b.textContent = 'لحظة…';
      var r = await sb.rpc('vacuum_mark_paid', { p_id: o.id, p_method: sel, p_note: ov.querySelector('#vpNote').value.trim() || null });
      if (r.error) { var er = ov.querySelector('#vpErr'); er.hidden = false; er.textContent = errText(r.error); b.disabled = false; b.textContent = 'تأكيد'; return; }
      close(ov); toast('انسجل الدفع للطلب ' + o.no + ' (' + METHOD_NAME[sel] + ')');
      o.pay_status = 'paid'; o.paid_method = sel; o.state = 'paid_' + sel;
      if (done) done(o);
    };
    setTimeout(function () { var f = ov.querySelector(sel ? '#vpOk' : '.vp-m button'); f && f.focus(); }, 30);
  }
  function undo(o, done) {
    var ov = dialog('<h3>تراجع عن الدفع · <span class="num">' + esc(o.no) + '</span></h3><p>الطلب بيرجع "لم يُحصّل". استخدمها بس إذا انسجل الدفع بالغلط.</p>' +
      '<input type="text" maxlength="200" placeholder="السبب" id="vpNote"><div class="vp-err" id="vpErr" hidden></div>' +
      '<div class="vp-act"><button type="button" class="vp-ok" id="vpOk" style="background:#B3261E">تراجع</button><button type="button" class="vp-no" id="vpNo">رجوع</button></div>');
    ov.querySelector('#vpNo').onclick = function () { close(ov); };
    ov.querySelector('#vpOk').onclick = async function () {
      var b = this; b.disabled = true;
      var r = await sb.rpc('vacuum_unmark_paid', { p_id: o.id, p_note: ov.querySelector('#vpNote').value.trim() || null });
      if (r.error) { var er = ov.querySelector('#vpErr'); er.hidden = false; er.textContent = errText(r.error); b.disabled = false; return; }
      close(ov); toast('رجع الطلب ' + o.no + ' غير مدفوع'); o.state = null; o.pay_status = null; o.paid_method = null;
      if (done) done(o);
    };
  }
  function toast(m, bad) {
    var t = document.getElementById('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.style.cssText = 'position:fixed;bottom:18px;inset-inline:16px;margin:0 auto;max-width:420px;z-index:90;padding:12px 16px;border-radius:14px;background:#16190F;color:#F4F6EE;font-weight:600;text-align:center'; document.body.appendChild(t); }
    t.textContent = m; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 3500);
  }
  // board buttons (cards are re-rendered from realtime; find the order in the page's own data through a lookup hook)
  document.addEventListener('click', async function (e) {
    var b = e.target.closest('[data-vpay],[data-vundo]'); if (!b || b.dataset.vpHandled) return;
    var id = b.dataset.vpay || b.dataset.vundo, lk = window.VacPay.lookup || window.__vacOrd, o = (lk ? lk(id) : null) || UNP[id] || null;
    if (!o) { var r = await sb.from('vacuum_orders').select('id,no,total,customer_name,pay,pay_method,pay_status,paid_method,status,fulfil,tap_charge_id').eq('id', id).maybeSingle(); o = r.data; }
    if (!o) return toast('الطلب ما انفتح', true);
    var done = function (x) { pill(); if (window.VacPay.onChange) window.VacPay.onChange(x); };
    await me();
    if (b.dataset.vpay) markPaid(o, done); else undo(o, done);
  });
  // orders board: "💰 لم يُدفع (N)" opens the unpaid list (no money totals here: totals live in the sales area)
  function ago(iso) { var m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); if (m < 60) return m + ' د'; var h = Math.floor(m / 60); if (h < 48) return h + ' س'; return Math.floor(h / 24) + ' يوم'; }
  function payUrl(o) { return o.pay_token ? 'https://locarbkw.com/vacuum/pay/?no=' + encodeURIComponent(o.no) + '&t=' + encodeURIComponent(o.pay_token) : ''; }
  var qrP = null;
  function qrLib() { if (window.qrcode) return Promise.resolve(true); if (qrP) return qrP; qrP = new Promise(function (ok) { var s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'; s.onload = function () { ok(true); }; s.onerror = function () { qrP = null; ok(false); }; document.head.appendChild(s); }); return qrP; }
  var UNP = {};
  function pill() {
    var el = document.getElementById('unpaidPill'); if (!el) return;
    sb.rpc('vacuum_unpaid_list').then(function (r) { if (r.error || !r.data) return; el.textContent = '💰 لم يُدفع (' + r.data.count + ')'; });
  }
  async function openUnpaid() {
    var ov = dialog('<h3>💰 لم يُدفع بعد</h3><p>جاري التحميل…</p>');
    await me();
    ov.querySelector('.vp-dlg').style.cssText = 'max-width:760px;max-height:88vh;overflow:auto';
    var r = await sb.rpc('vacuum_unpaid_list');
    if (r.error || !r.data) { ov.querySelector('.vp-dlg').innerHTML = '<h3>💰 لم يُدفع بعد</h3><p class="vp-err">' + errText(r.error) + '</p>'; return; }
    UNP = {}; r.data.rows.forEach(function (o) { UNP[o.id] = o; });
    var rows = r.data.rows.slice().reverse();
    ov.querySelector('.vp-dlg').innerHTML = '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><h3>💰 لم يُدفع بعد (' + rows.length + ')</h3><button type="button" class="vp-no" data-close style="flex:0;padding:8px 14px;border-radius:12px;border:0;font-weight:700">إغلاق</button></div>' +
      '<p>كل طلب مو ملغي وللحين ما انسجل دفعه. إذا العميل دفع، اضغط "✓ تم الدفع" واختار الطريقة.</p>' +
      (rows.length ? rows.map(function (o) {
        return '<div style="border:1px solid rgba(22,25,15,.12);border-radius:14px;padding:10px;display:grid;gap:6px">' +
          '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b class="num">' + esc(o.no) + '</b><span>' + esc(o.customer_name || '') + ' <span class="num" dir="ltr" style="color:#5C6352">' + esc(o.phone || '') + '</span></span>' + (money() ? '<b class="num">' + kd(o.total) + ' د.ك</b>' : '') + '</div>' +
          '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:.85rem"><span style="color:#5C6352">من ' + ago(o.created_at) + '</span>' + badge(o) +
          (payUrl(o) ? '<button type="button" class="vp-undo" style="border-style:solid;color:#16190F;border-color:rgba(22,25,15,.2)" data-ucopy="' + o.id + '">📋 نسخ رابط الدفع</button><button type="button" class="vp-undo" style="border-style:solid;color:#16190F;border-color:rgba(22,25,15,.2)" data-uqr="' + o.id + '">QR</button>' : '') +
          btn(o) + '</div><div data-qrbox="' + o.id + '"></div></div>';
      }).join('') : '<p>كل الطلبات مدفوعة 👍</p>');
    ov.querySelector('.vp-dlg').onclick = async function (e) {
      if (e.target.closest('[data-close]')) return close(ov);
      var c = e.target.closest('[data-ucopy]'); if (c) { var u = payUrl(UNP[c.dataset.ucopy]); try { await navigator.clipboard.writeText(u); toast('انسخ الرابط'); } catch (x) { window.prompt('انسخ الرابط:', u); } return; }
      var q = e.target.closest('[data-uqr]'); if (q) { var bx = ov.querySelector('[data-qrbox="' + q.dataset.uqr + '"]'); if (bx.innerHTML) { bx.innerHTML = ''; return; } await qrLib(); if (window.qrcode) { var qq = window.qrcode(0, 'M'); qq.addData(payUrl(UNP[q.dataset.uqr])); qq.make(); bx.innerHTML = '<div style="width:140px">' + qq.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) + '</div>'; } return; }
      if (e.target.closest('[data-vpay]')) { close(ov); }
    };
  }
  document.addEventListener('click', function (e) { if (e.target.closest('#unpaidPill')) { e.preventDefault(); openUnpaid(); } });
  setTimeout(pill, 1500); setInterval(pill, 60000);
  window.VacPay = { state: state, isPaid: isPaid, badge: badge, boardText: boardText, btn: btn, markPaid: markPaid, undo: undo, me: me, openUnpaid: openUnpaid, LABEL: LABEL, METHOD_NAME: METHOD_NAME, lookup: null, onChange: null };
})();

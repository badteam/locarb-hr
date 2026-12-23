/* LoCarb referral + rewards on حسابي (Badr, 2 Dec 2026; v2 9 Dec 2026).
   LCVREF.render(supabaseClient, lang)  — after the page has drawn the signed-in view.
   v2: one code for the vacuum shop and subscriptions, bezat only (no free days), the customer can pick his own code,
       no friend counts shown to the customer, and a «مكافآتي» card: what the bezat are worth and where to use them.
   A link like /vacuum/me/?ref=ABC123 (or /vacuum/?ref=) is kept until the visitor signs in or orders, then used once. */
(function () {
  var KEY = 'lcv-ref';
  try {
    var q = new URLSearchParams(location.search).get('ref');
    if (q && /^[A-Za-z0-9]{4,10}$/.test(q)) {
      localStorage.setItem(KEY, q.toUpperCase());
      var u = new URL(location.href); u.searchParams.delete('ref'); history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    }
  } catch (e) {}

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Number(n || 0).toLocaleString('en-US'); }
  function kd(n) { return Number(n || 0).toFixed(3); }
  function css() {
    if (document.getElementById('lref-css')) return;
    var s = document.createElement('style'); s.id = 'lref-css';
    s.textContent =
      '.lref .code{display:flex;align-items:center;justify-content:space-between;gap:10px;background:var(--sunk,#E9EDE1);border-radius:14px;padding:10px 14px;margin:10px 0}' +
      '.lref .code b{font-size:1.4rem;letter-spacing:.18em;font-family:ui-monospace,Menlo,monospace}' +
      '.lref .code button{border:0;background:none;color:var(--orange,#FF7700);font:inherit;font-weight:700;cursor:pointer;padding:4px}' +
      '.lref .btns{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
      '.lref .btns button{border:0;border-radius:14px;padding:12px;font:inherit;font-weight:700;cursor:pointer}' +
      '.lref .wa{background:#1FA855;color:#fff}.lref .cp{background:var(--sunk,#E9EDE1);color:var(--ink,#16190F)}' +
      '.lref .earn{display:flex;justify-content:space-between;align-items:center;background:var(--sunk,#E9EDE1);border-radius:12px;padding:10px 14px;margin-top:10px}' +
      '.lref .earn b{font-size:1.15rem}' +
      '.lref .use{display:flex;gap:8px;margin-top:8px}.lref .use input{flex:1;min-width:0;font:inherit;padding:10px 12px;border-radius:12px;border:1px solid var(--line,rgba(22,25,15,.15));text-transform:uppercase;letter-spacing:.15em;text-align:center;background:var(--surface,#fff);color:var(--ink,#16190F)}' +
      '.lref .use button{border:0;border-radius:12px;padding:10px 14px;font:inherit;font-weight:700;background:var(--orange,#FF7700);color:#fff;cursor:pointer}' +
      '.lref .msg{font-size:.9rem;min-height:1.2em;margin-top:6px}.lref .msg.bad{color:var(--danger,#B3261E)}.lref .msg.ok{color:var(--leaf,#3E8E41)}' +
      '.lref hr{border:0;border-top:1px solid var(--line,rgba(22,25,15,.12));margin:14px 0 8px}' +
      '.lrw .opt{border:1px solid var(--line,rgba(22,25,15,.12));border-radius:14px;padding:12px 14px;margin-top:10px}' +
      '.lrw .opt h3{margin:0;font-size:1rem;display:flex;justify-content:space-between;align-items:center;gap:8px}' +
      '.lrw .soon{opacity:.6}.lrw .tag{font-size:.75rem;font-weight:700;border-radius:999px;padding:3px 10px;background:var(--sunk,#E9EDE1);color:var(--muted,#5C6352)}' +
      '.lrw .tag.on{background:var(--orange,#FF7700);color:#fff}' +
      '.lrw .sl{margin-top:12px;padding:12px;border-radius:14px;background:var(--paper,#F4F6EE)}' +
      '.lrw .sl input[type=range]{width:100%;height:32px;margin:4px 0 0;accent-color:var(--orange,#FF7700);cursor:pointer}' +
      '.lrw .ends{display:flex;justify-content:space-between;font-size:.75rem;color:var(--muted,#5C6352)}' +
      '.lrw .worth{font-size:.95rem;text-align:center}.lrw .worth b{font-size:1.35rem;color:var(--orange-deep,#E86A00)}' +
      '.lrw a.go{display:block;text-align:center;margin-top:10px;border-radius:12px;padding:10px;background:var(--orange,#FF7700);color:#fff;font-weight:700;text-decoration:none}';
    document.head.appendChild(s);
  }
  function errText(e, ar) {
    var T = function (a, b) { return ar ? a : b; };
    switch (e) {
      case 'bad_code': return T('الكود غلط. تأكد منه وجرّب مرة ثانية.', 'That code is not right. Check it and try again.');
      case 'self': return T('هذا كودك أنت. اكتب كود صاحبك.', 'That is your own code. Enter your friend\'s code.');
      case 'already': return T('سجلت كود صاحبك قبل.', 'You already entered a friend\'s code.');
      case 'not_new': return T('الكود للعملاء الجدد بس.', 'The code is for new customers only.');
      case 'too_many': return T('محاولات كثيرة. جرّب بعد ساعة.', 'Too many tries. Try again in an hour.');
      case 'off': return T('الإحالة موقفة الحين.', 'Referrals are paused right now.');
      case 'taken': return T('هذا الكود مأخوذ. جرّب غيره.', 'That code is taken. Try another one.');
      case 'limit': return T('غيّرت كودك 3 مرات، هذا الحد.', 'You already changed your code 3 times.');
      default: return T('ما قدرنا نحفظ الكود. جرّب مرة ثانية.', 'We could not save the code. Try again.');
    }
  }

  function rewardsHtml(bz, T) {
    var bal = Number(bz.balance || 0), pv = Number(bz.point_value) || 0.001, min = Number(bz.min_redeem || 500);
    var st = bal >= 100 ? 50 : 1, start = Math.min(bal, Math.max(min, Math.round(bal / 2 / st) * st));
    var soon = function (a, b, da, db) { return '<div class="opt soon"><h3><span>' + T(a, b) + '</span><span class="tag">' + T('قريباً', 'Soon') + '</span></h3><div class="small">' + T(da, db) + '</div></div>'; };
    return '<h2>' + T('مكافآتي', 'My rewards') + '</h2>' +
      '<p class="small" style="margin:0">' + T('شنو تبي تسوي ببيزاتك؟ البيزات هدية منا لك، صالحة شهر من آخر طلب وكل طلب يجددها. وبيزات الإحالة بدون مدة.', 'What do you want to do with your Bezat? They are our gift, valid a month from your last order and renewed by every order. Referral Bezat have no end date.') + '</p>' +
      '<div class="opt"><h3><span>' + T('طلب من الفاكيوم', 'A vacuum shop order') + '</span><span class="tag on">' + T('متاح', 'Live') + '</span></h3>' +
      (bal > 0
        ? '<div class="sl"><div class="worth" id="lrwWorth"></div><input type="range" id="lrwRange" min="0" max="' + bal + '" step="' + st + '" value="' + start + '" aria-label="' + T('كم بيزة', 'How many Bezat') + '"><div class="ends"><span class="num">0</span><span>' + T('كل رصيدك ', 'All ') + '<span class="num">' + fmt(bal) + '</span></span></div></div>'
        : '<div class="small" style="margin-top:6px">' + T('ما عندك بيزات للحين. كل طلب يجمع لك بيزات.', 'No Bezat yet. Every order earns you some.') + '</div>') +
      '<div class="small" style="margin-top:6px">' + T('تستخدمها من صفحة الدفع: من ', 'Use them at checkout: from ') + '<span class="num">' + fmt(min) + '</span>' + T(' بيزة، ولين نص قيمة الطلب.', ' Bezat, up to half the order.') + '</div>' +
      '<a class="go" href="/vacuum/">' + T('اطلب الحين', 'Order now') + '</a></div>' +
      soon('تمديد اشتراكك', 'Extend your plan', 'أيام زيادة على اشتراكك بسعر يوم باقتك.', 'Extra days on your plan at your plan\'s daily price.') +
      soon('اشتراك جديد', 'A new plan', 'استخدم بيزاتك في اشتراك جديد.', 'Use your Bezat on a new plan.') +
      soon('المطاعم والفروع', 'Restaurants and branches', 'قول رقمك للكاشير ويستخدم بيزاتك.', 'Give the cashier your number to use your Bezat.') +
      soon('منتجات لوكارب', 'LoCarb products', 'الجرانولا والصوصات وغيرها.', 'Granola, sauces and more.');
  }
  function bindRewards(bz, T) {
    var rg = document.getElementById('lrwRange'); if (!rg) return;
    var pv = Number(bz.point_value) || 0.001, bal = Number(bz.balance || 0);
    var show = function () {
      var n = Number(rg.value) || 0; if (bal - n > 0 && bal - n < Number(rg.step)) n = bal;   // last stop = the whole balance
      if (Number(rg.max) - Number(rg.value) < Number(rg.step)) n = bal;
      var w = document.getElementById('lrwWorth');
      if (w) w.innerHTML = '<b class="num">' + fmt(n) + '</b> ' + T('بيزة تنزّل ', 'Bezat take ') + '<b class="num">' + kd(n * pv) + '</b> ' + T('د.ك من طلبك', 'KD off your order');
    };
    rg.oninput = show; show();
  }

  async function render(au, lang) {
    var ar = lang !== 'en', T = function (a, b) { return ar ? a : b; };
    var app = document.getElementById('app'); if (!app) return;
    var r; try { r = await au.rpc('bezat_ref_me'); } catch (e) { return; }
    var d = r && !r.error && r.data; if (!d || !d.linked) return;
    var pv = Number(d.point_value_kd) || 0.001, fp = Number(d.friend_points || 0);
    var pend = null; try { pend = localStorage.getItem(KEY); } catch (e) {}
    var note = '';
    if (pend && d.can_use && d.on) {
      var u = await au.rpc('bezat_ref_use', { p_code: pend, p_via: 'link' });
      var ud = u && u.data || {};
      if (ud.ok) { d.can_use = false; d.used_code = pend; note = '<div class="msg ok">' + T('سجلنا كود صاحبك. بتوصلك ' + fmt(fp) + ' بيزة هدية مع أول طلب أو اشتراك.', 'Your friend\'s code is saved. You get ' + fmt(fp) + ' Bezat with your first order or plan.') + '</div>'; }
      else note = '<div class="msg bad">' + esc(errText(ud.error, ar)) + '</div>';
      try { localStorage.removeItem(KEY); } catch (e) {}
    }
    css();
    var anchor = app.querySelector('section.card.bz') || app.querySelector('section.card.hero');
    var place = function (el) { var a = document.getElementById(el.id); if (a) a.remove(); if (anchor && anchor.nextSibling) app.insertBefore(el, anchor.nextSibling); else app.appendChild(el); anchor = el; };

    // «مكافآتي»
    try {
      var pr = await au.rpc('vacuum_profile'); var bz = (pr && pr.data && pr.data.bezat) || null;
      if (bz) { var rw = document.createElement('section'); rw.className = 'card lrw'; rw.id = 'lrw'; rw.innerHTML = rewardsHtml(bz, T); place(rw); bindRewards(bz, T); }
    } catch (e) {}

    if (!d.on) return;
    var link = 'https://locarbkw.com/vacuum/?ref=' + d.code;
    var share = T('هلا، أنا آكل من لوكارب وأكلهم صحي وطيب. اطلب من الفاكيوم أو اشترك بكودي ' + d.code + ' وتاخذ ' + fmt(fp) + ' بيزة هدية (' + kd(fp * pv) + ' د.ك): ',
                  'I eat from LoCarb, healthy and tasty. Order or subscribe with my code ' + d.code + ' and get ' + fmt(fp) + ' Bezat (' + kd(fp * pv) + ' KD): ') + link;
    var sec = document.createElement('section');
    sec.className = 'card lref'; sec.id = 'lref';
    sec.innerHTML = '<h2>' + T('كود الإحالة', 'Your referral code') + '</h2>' +
      '<p class="small" style="margin:0">' + T('كل ما طلب أحد من الفاكيوم بكودك تاخذ ', 'Every time someone orders from the vacuum shop with your code you get ') + '<b class="num">' + fmt(d.vac_per_kd) + '</b>' +
      T(' بيزة عن كل دينار. ولو اشترك، تاخذ ', ' Bezat per KD. If they subscribe, you get ') + '<b class="num">' + fmt(d.per_kd) + '</b>' +
      T(' عن كل دينار في اشتراكه الأول و', ' per KD on the first plan and ') + '<b class="num">' + fmt(d.renew_per_kd) + '</b>' +
      T(' في أول ' + d.renew_max + ' تجديدات. وصاحبك ياخذ ' + fmt(fp) + ' بيزة هدية.', ' on the first ' + d.renew_max + ' renewals. Your friend gets ' + fmt(fp) + ' Bezat as a gift.') + '</p>' +
      '<div class="code"><span class="small">' + T('كودك', 'Your code') + '</span><b dir="ltr" id="lrefCode">' + esc(d.code) + '</b>' +
        (Number(d.code_changes_left) > 0 ? '<button type="button" id="lrefEdit">' + T('غيّره', 'Change') + '</button>' : '') + '</div>' +
      '<div class="use" id="lrefEditBox" hidden><input id="lrefNew" maxlength="10" dir="ltr" autocomplete="off" placeholder="BADR10"><button type="button" id="lrefSave">' + T('احفظ', 'Save') + '</button></div>' +
      '<div class="btns" style="margin-top:8px"><button type="button" class="wa" id="lrefWa">' + T('شارك على الواتساب', 'Share on WhatsApp') + '</button>' +
      '<button type="button" class="cp" id="lrefCp">' + T('نسخ الرابط', 'Copy link') + '</button></div>' +
      '<div class="earn"><span class="small">' + T('بيزات كسبتها من كودك (بدون مدة)', 'Bezat earned from your code (no end date)') + '</span><b class="num">' + fmt(d.earned) + '</b></div>' +
      (d.can_use ? '<hr><div class="small">' + T('صاحبك عطاك كود؟ اكتبه هني قبل أول طلب أو اشتراك.', 'Got a code from a friend? Enter it before your first order or plan.') + '</div>' +
        '<div class="use"><input id="lrefIn" maxlength="10" dir="ltr" autocomplete="off" placeholder="ABC123"><button type="button" id="lrefGo">' + T('سجّل', 'Save') + '</button></div>' : '') +
      (d.used_code && !d.can_use ? '<hr><div class="small">' + T('سجلت كود صاحبك ', 'You used your friend\'s code ') + '<b dir="ltr">' + esc(d.used_code) + '</b></div>' : '') +
      '<div class="msg" id="lrefMsg"></div>' + note;
    place(sec);
    var msg = function (t, ok) { var m = document.getElementById('lrefMsg'); if (m) { m.textContent = t; m.className = 'msg ' + (ok ? 'ok' : 'bad'); } };
    document.getElementById('lrefWa').onclick = function () { window.open('https://wa.me/?text=' + encodeURIComponent(share), '_blank', 'noopener'); };
    document.getElementById('lrefCp').onclick = async function () {
      try { await navigator.clipboard.writeText(link); msg(T('نسخنا الرابط.', 'Link copied.'), true); }
      catch (e) { msg(T('ما قدرنا ننسخ. الرابط: ', 'Could not copy. The link: ') + link, true); }
    };
    var ed = document.getElementById('lrefEdit');
    if (ed) ed.onclick = function () { var b = document.getElementById('lrefEditBox'); b.hidden = !b.hidden; if (!b.hidden) document.getElementById('lrefNew').focus(); };
    var sv = document.getElementById('lrefSave');
    if (sv) sv.onclick = async function () {
      var v = String(document.getElementById('lrefNew').value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (v.length < 4 || v.length > 10 || !/[A-Z]/.test(v)) { msg(T('الكود من 4 لين 10 حروف أو أرقام بالإنجليزي، وفيه حرف واحد على الأقل.', 'Use 4 to 10 English letters or digits, with at least one letter.')); return; }
      sv.disabled = true;
      var s; try { s = await au.rpc('bezat_ref_set_code', { p_code: v }); } catch (e) { s = { data: { error: 'x' } }; }
      sv.disabled = false;
      var sd = s && s.data || {};
      if (sd.ok) render(au, lang).then(function () { msg(T('صار كودك ' + sd.code + '. الكود القديم ما يشتغل بعد.', 'Your code is now ' + sd.code + '. The old one no longer works.'), true); });
      else msg(errText(sd.error || 'x', ar));
    };
    var go = document.getElementById('lrefGo');
    if (go) go.onclick = async function () {
      var v = String(document.getElementById('lrefIn').value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      if (v.length < 4 || v.length > 10) { msg(errText('bad_code', ar)); return; }
      go.disabled = true;
      var u; try { u = await au.rpc('bezat_ref_use', { p_code: v, p_via: 'me_page' }); } catch (e) { u = { data: { error: 'x' } }; }
      go.disabled = false;
      var ud = u && u.data || {};
      if (ud.ok) render(au, lang).then(function () { msg(T('سجلنا كود صاحبك. هديتك توصلك مع أول طلب أو اشتراك.', 'Saved. Your gift comes with your first order or plan.'), true); });
      else msg(errText(ud.error || (u && u.error ? 'x' : ''), ar));
    };
  }
  window.LCVREF = { render: render };
})();

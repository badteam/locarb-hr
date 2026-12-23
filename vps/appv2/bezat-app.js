/* LoCarb Bezat in the subscriptions app (30 Nov 2026).
   Staff panel (appv2/index.html): Bezat box on the subscription page, under «الدفع والعنوان».
   Customer app (appv2/customer.html): balance card on home + «استخدم بيزاتك» on an unpaid subscription.
   Server: rpc bezat_wallet / bezat_use_on_sub / bezat_undo_on_sub (locarb-app). Max 50% of the amount, min balance 500. */
(function () {
  if (window.__bzApp) return; window.__bzApp = true;
  var STAFF = !/customer\.html/.test(location.pathname);
  var client = function () { try { return typeof sb !== 'undefined' ? sb : null; } catch (e) { return null; } };
  var n0 = function (x) { return Math.round(+x || 0).toLocaleString('en-US'); };
  var n3 = function (x) { return (+x || 0).toFixed(3); };
  var css = document.createElement('style');
  css.textContent = '.bz{margin-top:10px;padding:12px 14px;border-radius:14px;border:1px solid rgba(11,154,87,.35);background:rgba(11,154,87,.07);font-size:.92rem;line-height:1.6}' +
    '.bz b.big{font-size:1.15rem}.bz .bz-r{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px}' +
    '.bz button{border:0;border-radius:10px;padding:9px 14px;font:inherit;font-weight:700;cursor:pointer;background:#0B9A57;color:#fff}' +
    '.bz button.bz-g{background:transparent;color:inherit;border:1px solid currentColor;opacity:.8}.bz button:disabled{opacity:.5}.bz small{opacity:.75;display:block}';
  document.head.appendChild(css);
  var busy = false;
  function err(e) { var m = (e && (e.message || e.error_description)) || String(e || ''); return m.replace(/^.*?:\s*/, '') || 'صار خطأ'; }
  async function call(fn, args) { var c = client(); if (!c) throw new Error('no client'); var r = await c.rpc(fn, args); if (r.error) throw r.error; return r.data; }
  function pendTxt(w) { var p = (w.pending || []).reduce(function (a, x) { return a + (+x.points || 0); }, 0); return p ? '<small>بالطريق: ' + n0(p) + ' بيزة من الاشتراك، تنضاف بعد 7 أيام من الدفع</small>' : ''; }
  function boxHtml(w, sub, who) {
    var h = '<div><b class="big">' + n0(w.balance) + ' بيزة</b> · هدية منا، تتجدد شهر مع كل طلب، وبيزات الإحالة بدون مدة</div><small><a href="/b/terms/" target="_blank" rel="noopener">شروط البيزات</a></small>' + pendTxt(w);
    if (sub && sub.pending) {
      if (+w.used_points > 0) h += '<div class="bz-r"><span>مستخدم على هالاشتراك: <b>' + n0(w.used_points) + ' بيزة</b> (' + n3(w.used_kwd) + ' د.ك)</span><button class="bz-g" data-bz-undo="' + sub.id + '">رجّع البيزات</button></div>';
      else if (+w.can_use > 0) h += '<div class="bz-r"><button data-bz-use="' + sub.id + '">' + (who === 'staff' ? 'استخدم بيزات العميل' : 'استخدم بيزاتك') + ': ' + n0(w.can_use) + ' بيزة تنزل ' + n3(w.can_use_kd) + ' د.ك من المبلغ</button></div><small>تقدر تستخدمها لين نص مبلغ الاشتراك.</small>';
      else if (+w.balance > 0) h += '<small>تقدر تستخدم البيزات لما يوصل رصيدك ' + n0(w.min_points || 500) + ' بيزة.</small>';
    }
    return h;
  }
  async function act(el) {
    if (busy) return; busy = true; el.disabled = true;
    try {
      if (el.dataset.bzUse) await call('bezat_use_on_sub', { p_sub: +el.dataset.bzUse });
      else await call('bezat_undo_on_sub', { p_sub: +el.dataset.bzUndo });
      location.reload();
    } catch (e) { alert(err(e)); el.disabled = false; } finally { busy = false; }
  }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-bz-use],[data-bz-undo]'); if (b) { e.preventDefault(); e.stopPropagation(); act(b); } }, true);

  async function staffTick() {
    var S = window.__SUB; if (!S || !S.s) return;
    var h2 = [].slice.call(document.querySelectorAll('.panel h2')).find(function (x) { return x.textContent.trim() === 'الدفع والعنوان'; });
    if (!h2) return; var panel = h2.closest('.panel'); var key = S.s.id + ':' + S.s.total + ':' + S.s.status;
    var old = panel.querySelector('.bz'); if (old && old.dataset.k === key) return;
    var box = old || document.createElement('div'); box.className = 'bz'; box.dataset.k = key; box.innerHTML = 'بيزات لوكارب…';
    if (!old) panel.appendChild(box);
    try {
      var pending = S.s.status === 'pending_payment' && !S.s.paid_at;
      var w = await call('bezat_wallet', { p_customer: S.s.customer_id, p_sub: pending ? S.s.id : null });
      box.innerHTML = '<div style="font-weight:700;margin-bottom:2px">بيزات لوكارب</div>' + boxHtml(w, { id: S.s.id, pending: pending }, 'staff');
    } catch (e) { box.innerHTML = '<small>بيزات لوكارب: ما قدرنا نجيب الرصيد (' + err(e) + ')</small>'; }
  }
  var custDone = '';
  async function custTick() {
    var pay = document.querySelector('.card.warn [data-pay]'); var hd = document.querySelector('header.hd');
    if (!hd) return; var home = !!document.querySelector('.tabbar') && /هلا/.test(hd.textContent);
    if (!home) { custDone = ''; return; }
    var subId = pay ? +pay.dataset.pay : null; var key = String(subId);
    if (document.querySelector('.bz') && custDone === key) return; custDone = key;
    var box = document.querySelector('.bz') || document.createElement('section'); box.className = 'card bz';
    if (!box.parentNode) { var anchor = pay ? pay.closest('.card') : hd; anchor.insertAdjacentElement('afterend', box); }
    try {
      var w = await call('bezat_wallet', { p_sub: subId });
      if (!(+w.balance > 0) && !(w.pending || []).length && !(+w.used_points > 0)) { box.remove(); return; }
      box.innerHTML = '<div style="font-weight:700">بيزات لوكارب</div>' + boxHtml(w, subId ? { id: subId, pending: true } : null, 'customer');
    } catch (e) { box.remove(); }
  }
  setInterval(function () { (STAFF ? staffTick : custTick)().catch(function () {}); }, 1500);
})();

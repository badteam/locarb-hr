/* مبيعات الفاكيوم: قسم "تحصيل الفلوس" (مدفوع أونلاين / تم التحصيل / لم يُحصّل) لنفس الفترة.
   Add-on like sources.js: re-inserts itself after every re-render of #view. */
(function () {
  var V = document.getElementById('view'); if (!V || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var kd = function (n) { return Number(n || 0).toFixed(3); };
  var NAMES = { online: ['ok', '✓ مدفوع أونلاين'], paid_knet_door: ['ok', 'كي نت عند الاستلام · تم التحصيل'], paid_cash: ['ok', 'كاش · تم التحصيل'],
    paid_restaurant: ['ok', 'مدفوع بالمطعم'], paid_link: ['ok', 'مدفوع بالرابط · تأكيد يدوي'], link_unopened: ['wait', 'رابط الدفع ما انفتح'],
    link_opened: ['bad', 'انفتح الرابط وما دفع'], knet_due: ['wait', 'كي نت عند الاستلام · لم يُحصّل'], cash_due: ['wait', 'كاش · لم يُحصّل'] };
  var cache = {}, busy = null;
  function kwToday() { return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10); }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function range() {
    var r = 'month'; try { r = JSON.parse(localStorage.getItem('vac-sales-ui') || '{}').range || 'month'; } catch (e) {}
    var t = kwToday(), m0 = t.slice(0, 8) + '01';
    if (r === 'last_month') { var lm = addDays(m0, -1); return [lm.slice(0, 8) + '01', lm]; }
    if (r === '7') return [addDays(t, -6), t];
    if (r === '30') return [addDays(t, -29), t];
    if (r === '90') return [addDays(t, -89), t];
    if (r === 'custom') { var f = document.getElementById('from'), to = document.getElementById('to'); if (f && to && f.value && to.value) return [f.value, to.value]; }
    return [m0, t];
  }
  function html(D) {
    var rows = D.rows || [], paid = 0, due = 0;
    rows.forEach(function (r) { if (r.state === 'online' || r.state.indexOf('paid_') === 0) paid += Number(r.kd); else due += Number(r.kd); });
    var all = D.unpaid_all || {};
    return '<h2>تحصيل الفلوس</h2>' +
      '<p class="quiet">بهالفترة: تم التحصيل <b class="num">' + kd(paid) + '</b> د.ك · لم يُحصّل <b class="num" style="color:#B3261E">' + kd(due) + '</b> د.ك</p>' +
      (rows.length ? '<div class="tblwrap"><table><thead><tr><th>حالة الدفع</th><th class="n">الطلبات</th><th class="n">المبلغ</th></tr></thead><tbody>' +
        rows.map(function (r) { var l = NAMES[r.state] || ['wait', r.state]; return '<tr><td><span class="pb ' + l[0] + '">' + l[1] + '</span></td><td class="n num">' + r.orders + '</td><td class="n num">' + kd(r.kd) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '<p class="empty">ما في طلبات بهالفترة.</p>') +
      '<p class="quiet">كل الفلوس اللي للحين ما تحصّلت (من أول يوم): <b class="num">' + kd(all.kd) + '</b> د.ك في <b class="num">' + (all.orders || 0) + '</b> طلب · <a href="/my/vacuum-history/?tab=unpaid">افتح قائمة "لم يُدفع بعد"</a></p>';
  }
  function place() {
    if (document.getElementById('paybox')) return;
    var anchor = document.getElementById('srcbox') || V.querySelector('section.box'); if (!anchor) return;
    var box = document.createElement('section'); box.className = 'box'; box.id = 'paybox';
    box.innerHTML = '<h2>تحصيل الفلوس</h2><p class="quiet">جاري التحميل…</p>';
    anchor.after(box);
    var rd = range(), key = rd.join('_');
    if (cache[key]) { box.innerHTML = html(cache[key]); return; }
    var p = busy && busy.key === key ? busy.p : (busy = { key: key, p: sb.rpc('vacuum_pay_summary', { p_from: rd[0], p_to: rd[1] }) }).p;
    p.then(function (r) {
      var b = document.getElementById('paybox'); if (!b) return;
      if (r.error) { b.innerHTML = '<p class="quiet">ما تحمّل هالمرة. اضغط "تحديث" فوق.</p>'; return; }
      cache[key] = r.data; b.innerHTML = html(r.data);
    });
  }
  var st = document.createElement('style');
  st.textContent = '#paybox .pb{display:inline-block;font-size:.78rem;font-weight:700;border-radius:8px;padding:1px 8px}#paybox .pb.ok{background:#DDEBD3;color:#3E8E41}#paybox .pb.wait{background:rgba(224,161,0,.18);color:#8A6200}#paybox .pb.bad{background:rgba(179,38,30,.10);color:#B3261E}';
  document.head.appendChild(st);
  new MutationObserver(place).observe(V, { childList: true });
  document.getElementById('refresh') && document.getElementById('refresh').addEventListener('click', function () { cache = {}; });
  place();
})();

/* مبيعات الفاكيوم: قسم "الطلبات جاية منين" (من البكسل / روابط الإعلانات).
   Add-on: loaded after the page script; re-inserts itself after every re-render of #view. */
(function () {
  var V = document.getElementById('view'); if (!V || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var NAMES = { instagram: 'إعلانات انستقرام', snapchat: 'إعلانات سناب', google: 'جوجل', instagram_free: 'انستقرام (مش إعلان)', snapchat_free: 'سناب (مش إعلان)', whatsapp: 'واتساب', links: 'صفحة الروابط (لينك البايو)', other: 'مواقع ثانية', unknown: 'مش معروف (دخلوا مباشرة أو قبل التتبع)' };
  var CAMP = { vacuum_video: 'الفيديو', vacuum_carousel: 'الكاروسيل', vacuum_story: 'الستوري' };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var kd = function (n) { return Number(n || 0).toFixed(3); };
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
    var rows = D.by_source || [], max = Math.max.apply(null, rows.map(function (r) { return Number(r.kd); }).concat([0])) || 1;
    var total = rows.reduce(function (a, r) { return a + Number(r.kd); }, 0) || 1;
    return '<h2>الطلبات جاية منين</h2>' +
      (rows.length ? '<div class="bars">' + rows.map(function (r) {
        return '<div class="bar"><span>' + esc(NAMES[r.src] || r.src) + '</span><div class="meter"><i style="width:' + Math.max(2, Number(r.kd) / max * 100) + '%"></i></div><b class="num">' + kd(r.kd) + ' · ' + r.orders + ' طلب · ' + Math.round(Number(r.kd) / total * 100) + '%</b></div>';
      }).join('') + '</div>' : '<p class="empty">ما في طلبات بهالفترة.</p>') +
      ((D.by_campaign || []).length ? '<div class="tblwrap"><table><thead><tr><th>الإعلان</th><th class="n">الطلبات</th><th class="n">المبيعات</th></tr></thead><tbody>' +
        D.by_campaign.map(function (c) { return '<tr><td>' + esc(NAMES[c.src] || c.src) + ' · ' + esc(CAMP[c.campaign] || c.campaign || '—') + '</td><td class="n num">' + c.orders + '</td><td class="n num">' + kd(c.kd) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '') +
      '<p class="quiet">التتبع شغّال صح من ١٢ نوفمبر. الطلبات اللي قبله بتظهر "مش معروف". تفاصيل كل إعلان وصرفه في <a href="/my/ads/">صفحة الحملات الإعلانية</a>.</p>';
  }

  function place() {
    if (document.getElementById('srcbox')) return;
    var first = V.querySelector('section.box'); if (!first) return;
    var box = document.createElement('section'); box.className = 'box'; box.id = 'srcbox';
    box.innerHTML = '<h2>الطلبات جاية منين</h2><p class="quiet">جاري التحميل…</p>';
    first.after(box);
    var rd = range(), key = rd.join('_');
    if (cache[key]) { box.innerHTML = html(cache[key]); return; }
    var p = busy && busy.key === key ? busy.p : (busy = { key: key, p: sb.rpc('vacuum_sales_sources', { p_from: rd[0], p_to: rd[1] }) }).p;
    p.then(function (r) {
      var b = document.getElementById('srcbox'); if (!b) return;
      if (r.error) { b.innerHTML = '<p class="quiet">ما تحمّل هالمرة. اضغط "تحديث" فوق.</p>'; return; }
      cache[key] = r.data; b.innerHTML = html(r.data);
    });
  }
  new MutationObserver(place).observe(V, { childList: true });
  document.getElementById('refresh') && document.getElementById('refresh').addEventListener('click', function () { cache = {}; });
  place();
})();

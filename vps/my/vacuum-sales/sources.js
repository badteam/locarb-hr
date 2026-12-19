/* مبيعات الفاكيوم: قسم "الطلبات جاية منين" (من البكسل / روابط الإعلانات).
   Add-on: loaded after the page script; re-inserts itself after every re-render of #view.
   15 Dec: % only over tracked orders, no-link orders split into returning/new, campaign codes shown as ad names. */
(function () {
  var V = document.getElementById('view'); if (!V || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var NAMES = { instagram: 'إعلانات انستقرام', snapchat: 'إعلانات سناب', tiktok: 'إعلانات تيك توك', google: 'جوجل', instagram_free: 'انستقرام (مش إعلان)', snapchat_free: 'سناب (مش إعلان)', whatsapp: 'واتساب', links: 'صفحة الروابط (لينك البايو)', other: 'مواقع ثانية',
    direct_return: 'زبون قديم رجع بدون رابط', direct_new: 'زبون جديد بدون رابط معروف', before_tracking: 'قبل بدء التتبع',
    unknown: 'مش معروف (دخلوا مباشرة أو قبل التتبع)' };
  // Campaign codes (utm_campaign) in words, used when the ads page has no ad with that code.
  var KIND = { sales: 'حملة المبيعات', story: 'ستوري كلام بدر', yadda: 'فيديو اليدّة (البرجر والجيم)', video: 'فيديو البافلو', carousel: 'الكاروسيل' };
  var MON = { jan: 'يناير', feb: 'فبراير', mar: 'مارس', apr: 'أبريل', may: 'مايو', jun: 'يونيو', jul: 'يوليو', aug: 'أغسطس', sep: 'سبتمبر', oct: 'أكتوبر', nov: 'نوفمبر', dec: 'ديسمبر' };
  function campName(c) {
    var names = c.names || [];
    if (!c.campaign) return 'بدون اسم حملة';
    if (names.length === 1) return esc(names[0]);
    var m = /^vacuum_([a-z]+?)(?:_([a-z]{3}))?$/.exec(c.campaign), base = m && KIND[m[1]] ? KIND[m[1]] + (m[2] && MON[m[2]] ? ' · ' + MON[m[2]] : '') : esc(c.campaign);
    return names.length > 1 ? base + ' <span class="quiet" title="' + esc(names.join('، ')) + '">(' + names.length + ' إعلانات: ' + esc(names.join('، ')) + ')</span>' : base;
  }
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
    // Shares only over orders from the day tracking started; orders before it get their own line with no %.
    var all = D.by_source || [], pre = all.filter(function (r) { return r.src === 'before_tracking'; })[0];
    var rows = all.filter(function (r) { return r.src !== 'before_tracking'; });
    var max = Math.max.apply(null, all.map(function (r) { return Number(r.kd); }).concat([0])) || 1;
    var total = (D.tracked_kd != null ? Number(D.tracked_kd) : rows.reduce(function (a, r) { return a + Number(r.kd); }, 0)) || 1;
    var bar = function (r, share) {
      return '<div class="bar"><span>' + esc(NAMES[r.src] || r.src) + '</span><div class="meter"><i style="width:' + Math.max(2, Number(r.kd) / max * 100) + '%"></i></div><b class="num">' + kd(r.kd) + ' · ' + r.orders + ' طلب' + (share ? ' · ' + Math.round(Number(r.kd) / total * 100) + '%' : '') + '</b></div>';
    };
    return '<h2>الطلبات جاية منين</h2>' +
      (all.length ? '<div class="bars">' + rows.map(function (r) { return bar(r, true); }).join('') + (pre ? bar(pre, false) : '') + '</div>' : '<p class="empty">ما في طلبات بهالفترة.</p>') +
      ((D.by_campaign || []).length ? '<div class="tblwrap"><table><thead><tr><th>الإعلان</th><th class="n">الطلبات</th><th class="n">المبيعات</th></tr></thead><tbody>' +
        D.by_campaign.map(function (c) { return '<tr><td>' + esc(NAMES[c.src] || c.src) + ' · ' + campName(c) + '</td><td class="n num">' + c.orders + '</td><td class="n num">' + kd(c.kd) + '</td></tr>'; }).join('') +
        '</tbody></table></div>' : '') +
      '<p class="quiet">التتبع شغّال من ١٢ نوفمبر، والنسب محسوبة من بعده بس' + (pre ? ' (طلبات "قبل بدء التتبع" ظاهرة تحت بدون نسبة)' : '') + '. "بدون رابط" يعني الزبون فتح الموقع من غير رابط إعلان أو رابط البايو، مثل رابط منسوخ أو من الواتساب. تفاصيل كل إعلان وصرفه في <a href="/my/ads/">صفحة الحملات الإعلانية</a>.</p>';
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

/* مبيعات الفاكيوم: خانة "توقع آخر الشهر" تحت كروت الأرقام فوق.
   Add-on like sources.js: loaded after the page script; re-inserts itself after every re-render of #view.
   Data: RPC public.vacuum_sales_forecast() (permission vacuum_reports).
   Recorded sales = all non-cancelled orders; collected = pay_status 'paid' (same as the تحصيل box). No "صافي" while costs are missing. Recomputed on every page open / refresh. */
(function () {
  var V = document.getElementById('view'); if (!V || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var int = function (n) { return n == null ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }); };
  var kd3 = function (n) { return Number(n || 0).toFixed(3); };
  var pc = function (n) { return n == null ? '—' : '<bdi dir="ltr">' + (n > 0 ? '+' : '') + Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%</bdi>'; };
  var data = null, busy = null;

  if (!document.getElementById('fc-css')) {
    var st = document.createElement('style'); st.id = 'fc-css';
    st.textContent =
      '#fcbox .fcg{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}' +
      '#fcbox .stat .rng{font-size:.75rem;color:var(--muted);font-weight:600}' +
      '#fcbox .stat.main{background:var(--ink);color:var(--paper)} #fcbox .stat.main span,#fcbox .stat.main .rng{color:rgba(244,246,238,.75)}' +
      '#fcbox .up{color:var(--leaf)} #fcbox .down{color:var(--danger)}' +
      '@media (max-width:760px){#fcbox .fcg{grid-template-columns:repeat(2,minmax(0,1fr))}}';
    document.head.appendChild(st);
  }

  function html(d) {
    var f = d.forecast || {}, g = d.growth || {}, m = d.mtd || {}, a = d.ads || {}, c = d.costs || {};
    // old RPC (before 20261212) has no costs block: treat as complete so the box still renders
    var ok = d.costs ? !!c.complete : true;
    var trend = { faster: '▲ النمو قاعد يسرع', slower: '▼ النمو قاعد يهدى', steady: 'النمو ثابت', 'new': '' }[g.trend] || '';
    return '<div class="hrow"><h2>توقع آخر الشهر</h2><span class="quiet">يتحدّث كل يوم · باقي ' + d.days_left + ' يوم</span></div>' +
      '<div class="fcg">' +
        '<div class="stat main"><span>' + (ok ? 'الربح المتوقع' : 'الربح المتوقع (تقديري)') + '</span><b class="num">' + int(f.profit) + ' <small>د.ك</small></b><i class="rng num">بين ' + int(f.profit_low) + ' و ' + int(f.profit_high) + '</i></div>' +
        (ok
          ? '<div class="stat"><span>الصافي بعد البيزات</span><b class="num">' + int(f.net_profit) + ' <small>د.ك</small></b><i class="rng num">بيزات متوقعة ' + int(f.bezat_kd) + ' د.ك</i></div>'
          : '<div class="stat"><span>بعد البيزات (تقدير، مو صافي)</span><b class="num">' + int(f.margin_estimate) + ' <small>د.ك</small></b><i class="rng num">بيزات متوقعة ' + int(f.bezat_kd) + ' د.ك</i></div>') +
        '<div class="stat"><span>المبيعات المتوقعة</span><b class="num">' + int(f.revenue) + ' <small>د.ك</small></b><i class="rng num">بين ' + int(f.revenue_low) + ' و ' + int(f.revenue_high) + '</i></div>' +
        '<div class="stat"><span>نمو الربح عن الأسبوع اللي طاف</span><b class="num ' + ((g.profit_week_pct || 0) >= 0 ? 'up' : 'down') + '">' + pc(g.profit_week_pct) + '</b><i class="rng">' + trend +
          (g.prev_week_pct != null ? ' · قبله ' + pc(g.prev_week_pct) : '') + '</i></div>' +
      '</div>' +
      (ok ? '' : '<div class="warn"><b class="num">' + int(c.missing_lines_mtd) + '</b> وجبة هالشهر تكلفتها ناقصة (مبيعاتها <b class="num">' + kd3(c.missing_sales_kd_mtd) + '</b> د.ك)، فالربح محسوب أعلى من الحقيقي. ما نسميه صافي لين تكتمل التكاليف في صفحة حساب التكلفة.</div>') +
      '<p class="quiet">لحد الحين: مبيعات مسجّلة <b class="num">' + int(m.revenue) + '</b> د.ك (' + int(m.orders) + ' طلب)' +
        (m.collected != null ? '، منها محصّل <b class="num">' + int(m.collected) + '</b> د.ك' +
          (Number(m.not_collected) > 0 ? ' وللحين ما تحصّل <b class="num" style="color:var(--danger)">' + kd3(m.not_collected) + '</b> د.ك' : '') : '') +
        '. ربح <b class="num">' + int(m.profit) + '</b> د.ك. ' +
        'الحساب: متوسط آخر ٧ أيام كاملة × نمو الأسبوع (يهدى شوي شوي) × فرق أيام الأسبوع. الأقل = لو البيع ثبت، والأعلى = لو النمو كمّل بنفس السرعة.' +
        (a.usd_last7 ? ' الإعلانات آخر ٧ أيام <b class="num">' + int(a.usd_last7) + '$</b> (' + (a.profit_per_usd || '—') + ' د.ك ربح لكل دولار، للعلم: بيانات الإعلانات ناقصة بعض الأيام).' : '') + '</p>';
  }

  var failed = false;
  var FAIL = '<div class="hrow"><h2>توقع آخر الشهر</h2><button type="button" class="pill" id="fcretry">حاول مرة ثانية</button></div><p class="quiet">التوقع ما تحمّل هالمرة. باقي الصفحة شغالة عادي.</p>';
  V.addEventListener('click', function (e) {
    if (!e.target.closest('#fcretry')) return;
    failed = false; busy = null; var b = document.getElementById('fcbox'); if (b) b.remove(); place();
  });
  function place() {
    if (document.getElementById('fcbox')) return;
    var tiles = V.querySelector('.tiles'); if (!tiles) return;
    var box = document.createElement('section'); box.className = 'box'; box.id = 'fcbox';
    box.innerHTML = data ? html(data) : failed ? FAIL : '<h2>توقع آخر الشهر</h2><p class="quiet">جاري الحساب…</p>';
    tiles.after(box);
    if (data || failed) return;
    (busy || (busy = sb.rpc('vacuum_sales_forecast'))).then(function (r) {
      var b = document.getElementById('fcbox');
      // before 13 Dec an error hid the box silently, so nobody saw it was missing; now it says so
      if (r.error) { failed = true; busy = null; if (b) b.innerHTML = FAIL; return; }
      data = r.data; if (b) b.innerHTML = html(data);
    });
  }
  new MutationObserver(place).observe(V, { childList: true });
  var rf = document.getElementById('refresh');
  rf && rf.addEventListener('click', function () { data = null; busy = null; failed = false; });
  place();
})();

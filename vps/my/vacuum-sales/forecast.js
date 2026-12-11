/* مبيعات الفاكيوم: خانة "توقع آخر الشهر" تحت كروت الأرقام فوق.
   Add-on like sources.js: loaded after the page script; re-inserts itself after every re-render of #view.
   Data: RPC public.vacuum_sales_forecast() (permission vacuum_reports). Recomputed on every page open / refresh. */
(function () {
  var V = document.getElementById('view'); if (!V || !window.supabase) return;
  var sb = window.supabase.createClient('https://kuvccaqlyyskuvwoykbs.supabase.co', 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var int = function (n) { return n == null ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 }); };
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
    var f = d.forecast || {}, g = d.growth || {}, m = d.mtd || {}, a = d.ads || {};
    var trend = { faster: '▲ النمو قاعد يسرع', slower: '▼ النمو قاعد يهدى', steady: 'النمو ثابت', 'new': '' }[g.trend] || '';
    return '<div class="hrow"><h2>توقع آخر الشهر</h2><span class="quiet">يتحدّث كل يوم · باقي ' + d.days_left + ' يوم</span></div>' +
      '<div class="fcg">' +
        '<div class="stat main"><span>الربح المتوقع</span><b class="num">' + int(f.profit) + ' <small>د.ك</small></b><i class="rng num">بين ' + int(f.profit_low) + ' و ' + int(f.profit_high) + '</i></div>' +
        '<div class="stat"><span>الصافي بعد البيزات</span><b class="num">' + int(f.net_profit) + ' <small>د.ك</small></b><i class="rng num">بيزات متوقعة ' + int(f.bezat_kd) + ' د.ك</i></div>' +
        '<div class="stat"><span>المبيعات المتوقعة</span><b class="num">' + int(f.revenue) + ' <small>د.ك</small></b><i class="rng num">بين ' + int(f.revenue_low) + ' و ' + int(f.revenue_high) + '</i></div>' +
        '<div class="stat"><span>نمو الربح عن الأسبوع اللي طاف</span><b class="num ' + ((g.profit_week_pct || 0) >= 0 ? 'up' : 'down') + '">' + pc(g.profit_week_pct) + '</b><i class="rng">' + trend +
          (g.prev_week_pct != null ? ' · قبله ' + pc(g.prev_week_pct) : '') + '</i></div>' +
      '</div>' +
      '<p class="quiet">لحد الحين: ربح <b class="num">' + int(m.profit) + '</b> د.ك من <b class="num">' + int(m.revenue) + '</b> د.ك مبيعات (' + int(m.orders) + ' طلب). ' +
        'الحساب: متوسط آخر ٧ أيام كاملة × نمو الأسبوع (يهدى شوي شوي) × فرق أيام الأسبوع. الأقل = لو البيع ثبت، والأعلى = لو النمو كمّل بنفس السرعة.' +
        (a.usd_last7 ? ' الإعلانات آخر ٧ أيام <b class="num">' + int(a.usd_last7) + '$</b> (' + (a.profit_per_usd || '—') + ' د.ك ربح لكل دولار، للعلم: بيانات الإعلانات ناقصة بعض الأيام).' : '') + '</p>';
  }

  function place() {
    if (document.getElementById('fcbox')) return;
    var tiles = V.querySelector('.tiles'); if (!tiles) return;
    var box = document.createElement('section'); box.className = 'box'; box.id = 'fcbox';
    box.innerHTML = data ? html(data) : '<h2>توقع آخر الشهر</h2><p class="quiet">جاري الحساب…</p>';
    tiles.after(box);
    if (data) return;
    (busy || (busy = sb.rpc('vacuum_sales_forecast'))).then(function (r) {
      var b = document.getElementById('fcbox'); if (!b) return;
      if (r.error) { b.hidden = true; busy = null; return; }
      data = r.data; b.innerHTML = html(data);
    });
  }
  new MutationObserver(place).observe(V, { childList: true });
  var rf = document.getElementById('refresh');
  rf && rf.addEventListener('click', function () { data = null; busy = null; });
  place();
})();

/* مبيعات الفاكيوم: خانة "توقع آخر الشهر" تحت كروت الأرقام فوق.
   Add-on like sources.js: loaded after the page script; re-inserts itself after every re-render of #view.
   Data: RPC public.vacuum_sales_forecast() (permission vacuum_reports).
   Since 20261214: profit is on PAID orders only, and there are two profits: after food, and after direct costs (packaging from inventory prices, Tap %, delivery trip cost, recorded ads). Tap %, delivery cost and boxes per order are owner-editable assumptions (vacuum_set_costs). No "صافي" while costs are missing. Recomputed on every page open / refresh. */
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
      '#fcbox .fcd{margin-top:10px;font-size:.9rem;line-height:1.7}' +
      '#fcbox .asm{font-style:normal;font-size:.7rem;font-weight:700;background:var(--warn-bg,#fff3cd);color:var(--warn-ink,#7a5a00);border-radius:6px;padding:0 5px;margin-inline-start:3px}' +
      '#fcbox .fce{margin-top:6px} #fcbox .fce summary{cursor:pointer;font-weight:700} #fcbox .fce label{display:flex;gap:8px;align-items:center;margin:6px 0} #fcbox .fce label.chk{font-size:.8rem;margin-top:-4px} #fcbox .fce input[type=number]{width:90px}' +
      '@media (max-width:760px){#fcbox .fcg{grid-template-columns:repeat(2,minmax(0,1fr))}}';
    document.head.appendChild(st);
  }

  function html(d) {
    var f = d.forecast || {}, g = d.growth || {}, m = d.mtd || {}, a = d.ads || {}, c = d.costs || {}, x = d.assumptions || null, dc = f.direct_costs || {};
    // old RPC (before 20261212) has no costs block: treat as complete so the box still renders
    var ok = d.costs ? !!c.complete : true;
    var trend = { faster: '▲ النمو قاعد يسرع', slower: '▼ النمو قاعد يهدى', steady: 'النمو ثابت', 'new': '' }[g.trend] || '';
    // before 20261214 there is no direct_profit: keep the old box exactly
    var hasDirect = f.direct_profit != null;
    var asm = x ? (x.assumed || []) : [];
    var tag = function (k) { return asm.indexOf(k) >= 0 ? ' <i class="asm">افتراض</i>' : ''; };
    var main = hasDirect
      ? '<div class="stat main"><span>' + (ok ? 'الربح بعد المصاريف المباشرة' : 'الربح بعد المصاريف المباشرة (تقديري)') + '</span><b class="num">' + int(f.direct_profit) + ' <small>د.ك</small></b><i class="rng num">بين ' + int(f.direct_profit_low) + ' و ' + int(f.direct_profit_high) + ' · ' + (f.direct_margin_pct == null ? '—' : f.direct_margin_pct + '%') + ' من المبيعات</i></div>' +
        '<div class="stat"><span>الربح بعد الأكل بس</span><b class="num">' + int(f.profit) + ' <small>د.ك</small></b><i class="rng num">قبل التغليف والعمولة والتوصيل والإعلانات</i></div>'
      : '<div class="stat main"><span>' + (ok ? 'الربح المتوقع' : 'الربح المتوقع (تقديري)') + '</span><b class="num">' + int(f.profit) + ' <small>د.ك</small></b><i class="rng num">بين ' + int(f.profit_low) + ' و ' + int(f.profit_high) + '</i></div>' +
        (ok
          ? '<div class="stat"><span>الصافي بعد البيزات</span><b class="num">' + int(f.net_profit) + ' <small>د.ك</small></b><i class="rng num">بيزات متوقعة ' + int(f.bezat_kd) + ' د.ك</i></div>'
          : '<div class="stat"><span>بعد البيزات (تقدير، مو صافي)</span><b class="num">' + int(f.margin_estimate) + ' <small>د.ك</small></b><i class="rng num">بيزات متوقعة ' + int(f.bezat_kd) + ' د.ك</i></div>');
    return '<div class="hrow"><h2>توقع آخر الشهر</h2><span class="quiet">يتحدّث كل يوم · باقي ' + d.days_left + ' يوم' + (d.basis === 'paid' ? ' · الطلبات المدفوعة بس' : '') + '</span></div>' +
      '<div class="fcg">' + main +
        '<div class="stat"><span>' + (d.basis === 'paid' ? 'المبيعات المدفوعة المتوقعة' : 'المبيعات المتوقعة') + '</span><b class="num">' + int(f.revenue) + ' <small>د.ك</small></b><i class="rng num">بين ' + int(f.revenue_low) + ' و ' + int(f.revenue_high) + '</i></div>' +
        '<div class="stat"><span>نمو الربح عن الأسبوع اللي طاف</span><b class="num ' + ((g.profit_week_pct || 0) >= 0 ? 'up' : 'down') + '">' + pc(g.profit_week_pct) + '</b><i class="rng">' + trend +
          (g.prev_week_pct != null ? ' · قبله ' + pc(g.prev_week_pct) : '') + '</i></div>' +
      '</div>' +
      (hasDirect
        ? '<div class="fcd"><b>المصاريف المباشرة المتوقعة للشهر:</b> ' +
            'التغليف <b class="num">' + int(dc.packaging) + '</b> د.ك · ' +
            'عمولة Tap <b class="num">' + int(dc.tap) + '</b> د.ك' + tag('tap_pct') + ' · ' +
            'التوصيل <b class="num">' + int(dc.delivery) + '</b> د.ك' + tag('delivery_kd') + ' · ' +
            'الإعلانات المسجّلة <b class="num">' + int(dc.ads) + '</b> د.ك' +
          '<br><span class="quiet">التغليف من أسعار المخزون: <b class="num">' + kd3(x && x.pack_per_meal_kd) + '</b> لكل وجبة (كيس + ستيكر) و<b class="num">' + kd3(x && x.pack_per_order_kd) + '</b> لكل طلب (' + (x ? x.boxes_per_order : 1) + ' بوكس + ستيكر البوكس)' + tag('boxes_per_order') +
          '. Tap <b class="num">' + (x ? x.tap_pct : '—') + '%</b> على الكي نت والكارد وأبل باي. التوصيل <b class="num">' + kd3(x && x.delivery_kd) + '</b> لكل طلب توصيل. الإعلانات ناقصة بعض الأيام، فالرقم الحقيقي ممكن أقل. ما فيه رواتب الطبخ والتغليف ولا الإيجار.</span>' +
          '<details class="fce"><summary>عدّل الافتراضات</summary>' +
            '<label>عمولة Tap % <input type="number" id="fcTap" min="0" max="10" step="0.05" value="' + (x ? x.tap_pct : 2) + '"></label><label class="chk"><input type="checkbox" id="fcTapR"' + (asm.indexOf('tap_pct') < 0 ? ' checked' : '') + '> رقم حقيقي من Tap</label>' +
            '<label>تكلفة مشوار التوصيل للطلب (د.ك) <input type="number" id="fcDlv" min="0" max="5" step="0.05" value="' + (x ? x.delivery_kd : 0.75) + '"></label><label class="chk"><input type="checkbox" id="fcDlvR"' + (asm.indexOf('delivery_kd') < 0 ? ' checked' : '') + '> رقم حقيقي</label>' +
            '<label>عدد البوكسات في الطلب <input type="number" id="fcBox" min="0" max="5" step="0.5" value="' + (x ? x.boxes_per_order : 1) + '"></label><label class="chk"><input type="checkbox" id="fcBoxR"' + (asm.indexOf('boxes_per_order') < 0 ? ' checked' : '') + '> رقم حقيقي</label>' +
            '<div><button type="button" class="pill" id="fcSave">حفظ</button> <span id="fcMsg" class="quiet"></span></div>' +
            '<p class="quiet">أسعار الكيس والستيكر والبوكس تمشي مع آخر سعر في المخزون، ما تحتاج تعديل هني.</p>' +
          '</details></div>'
        : '') +
      (ok ? '' : '<div class="warn"><b class="num">' + int(c.missing_lines_mtd) + '</b> وجبة هالشهر تكلفتها ناقصة (مبيعاتها <b class="num">' + kd3(c.missing_sales_kd_mtd) + '</b> د.ك)، فالربح محسوب أعلى من الحقيقي. ما نسميه صافي لين تكتمل التكاليف في صفحة حساب التكلفة.</div>') +
      '<p class="quiet">لحد الحين: مبيعات مسجّلة <b class="num">' + int(m.revenue) + '</b> د.ك' +
        (m.collected != null ? '، منها مدفوع <b class="num">' + int(m.collected) + '</b> د.ك (' + int(m.orders) + ' طلب)' +
          (Number(m.not_collected) > 0 ? ' وللحين ما اندفع <b class="num" style="color:var(--danger)">' + kd3(m.not_collected) + '</b> د.ك (ما ينحسب في الربح)' : '') : ' (' + int(m.orders) + ' طلب)') +
        '. ربح بعد الأكل <b class="num">' + int(m.profit) + '</b> د.ك' +
        (hasDirect ? '، وبعد التغليف وTap والتوصيل والإعلانات <b class="num">' + int(Number(m.profit) - Number(m.packaging_kd || 0) - Number(m.tap_kd || 0) - Number(m.delivery_kd || 0) - Number(m.ads_kd || 0)) + '</b> د.ك' : '') + '. ' +
        'البيزات هدية مو فلوس، بس للعلم: <b class="num">' + int(f.bezat_kd) + '</b> د.ك بقيمتها الكاملة لو انصرفت كلها. ' +
        'الحساب: متوسط آخر ٧ أيام كاملة × نمو الأسبوع (يهدى شوي شوي) × فرق أيام الأسبوع. الأقل = لو البيع ثبت، والأعلى = لو النمو كمّل بنفس السرعة.' +
        (a.usd_last7 ? ' الإعلانات آخر ٧ أيام <b class="num">' + int(a.usd_last7) + '$</b> (' + (a.profit_per_usd || '—') + ' د.ك ربح بعد الأكل لكل دولار).' : '') + '</p>';
  }

  V.addEventListener('click', async function (e) {
    var b = e.target.closest('#fcSave'); if (!b) return;
    var v = function (id) { return Number(document.getElementById(id).value); }, ck = function (id) { return document.getElementById(id).checked; };
    var p = { tap_pct: v('fcTap'), delivery_kd: v('fcDlv'), boxes_per_order: v('fcBox'), tap_real: ck('fcTapR'), delivery_real: ck('fcDlvR'), boxes_real: ck('fcBoxR') };
    var msg = document.getElementById('fcMsg');
    if (!(p.tap_pct >= 0 && p.tap_pct <= 10 && p.delivery_kd >= 0 && p.delivery_kd <= 5 && p.boxes_per_order >= 0 && p.boxes_per_order <= 5)) { msg.textContent = 'في رقم برا الحدود: Tap بين 0 و10، التوصيل بين 0 و5، البوكسات بين 0 و5.'; return; }
    b.disabled = true; msg.textContent = 'جاري الحفظ…';
    var r = await sb.rpc('vacuum_set_costs', { p: p }); b.disabled = false;
    if (r.error) { msg.textContent = 'ما انحفظ: ' + ((r.error.message || '').indexOf('owner') >= 0 ? 'التعديل للمالك بس' : r.error.message); return; }
    msg.textContent = '✓ انحفظ، جاري إعادة الحساب…';
    data = null; busy = null; var box = document.getElementById('fcbox'); if (box) box.remove(); place();
  });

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

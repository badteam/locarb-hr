/* LoCarb — vacuum sales page: end-of-month forecast box (under the profit card).
 * Data: RPC public.vacuum_sales_forecast() on locarb-hr (permission vacuum_reports). Recomputed on every page open.
 * Install on the sales page: <script src="forecast.js" defer></script> before </body>.
 * Optional: put <div id="vacuum-forecast"></div> where the box should go; otherwise it goes right after the profit card.
 */
(function () {
  'use strict';
  var URL = 'https://kuvccaqlyyskuvwoykbs.supabase.co';
  var KEY = 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_'; // publishable key (public by design)

  function fmt(n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return Number(n).toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  function pct(n) {
    if (n === null || n === undefined) return '—';
    return '<bdi dir="ltr">' + (n > 0 ? '+' : '') + Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%</bdi>';
  }

  function token() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k)) {
          var v = JSON.parse(localStorage.getItem(k));
          if (v && (v.access_token || (v.currentSession && v.currentSession.access_token)))
            return v.access_token || v.currentSession.access_token;
        }
      }
    } catch (e) {}
    return null;
  }

  function pageClient() {
    var names = ['sb', 'supabaseClient', 'supa', 'db', 'client', 'SB'];
    for (var i = 0; i < names.length; i++) {
      var c = window[names[i]];
      if (c && typeof c.rpc === 'function') return c;
    }
    return null;
  }

  function load() {
    var c = pageClient();
    if (c) {
      return c.rpc('vacuum_sales_forecast').then(function (r) {
        if (r.error) throw r.error;
        return r.data;
      });
    }
    var t = token();
    return fetch(URL + '/rest/v1/rpc/vacuum_sales_forecast', {
      method: 'POST',
      headers: { apikey: KEY, Authorization: 'Bearer ' + (t || KEY), 'Content-Type': 'application/json' },
      body: '{}'
    }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    });
  }

  function css() {
    if (document.getElementById('vf-css')) return;
    var s = document.createElement('style');
    s.id = 'vf-css';
    s.textContent =
      '.vf{direction:rtl;font-family:inherit;background:#F7F9F5;border:1px solid #DDE5D8;border-radius:14px;padding:14px 16px;margin:12px 0;color:#1d2a22}' +
      '.vf h4{margin:0 0 10px;font-size:15px;color:#1F6B45;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}' +
      '.vf h4 small{font-weight:400;color:#6b7a70;font-size:12px}' +
      '.vf .g{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}' +
      '.vf .c{background:#fff;border-radius:10px;padding:10px 12px;border:1px solid #EEF1EC}' +
      '.vf .l{font-size:12px;color:#6b7a70}' +
      '.vf .v{font-size:22px;font-weight:700;margin-top:2px;font-variant-numeric:tabular-nums}' +
      '.vf .v span{font-size:12px;font-weight:400;color:#6b7a70}' +
      '.vf .r{font-size:12px;color:#6b7a70;margin-top:2px}' +
      '.vf .up{color:#1F6B45}.vf .dn{color:#B42318}' +
      '.vf .n{font-size:11.5px;color:#7a877f;margin-top:10px;line-height:1.6}';
    document.head.appendChild(s);
  }

  function mountPoint() {
    var el = document.getElementById('vacuum-forecast');
    if (el) return { el: el, mode: 'inside' };
    // find the profit card: the smallest element whose own text is a profit label
    var cands = Array.prototype.slice.call(document.querySelectorAll('div,span,p,h3,h4,h5,label,small,td,th'));
    for (var i = 0; i < cands.length; i++) {
      var t = (cands[i].childNodes.length === 1 && cands[i].firstChild.nodeType === 3) ? cands[i].textContent.trim() : '';
      if (/^(صافي\s*)?(الربح|الأرباح|ربح)$/.test(t)) {
        var card = cands[i].closest('[class*="card"],[class*="kpi"],[class*="stat"],[class*="box"],[class*="tile"]') ||
                   cands[i].parentElement.parentElement || cands[i].parentElement;
        // if the card sits in a grid row, put the box after the whole row
        var row = card.parentElement;
        var disp = row ? getComputedStyle(row).display : '';
        if (row && row !== document.body && /grid|flex/.test(disp) && row.children.length > 1)
          return { el: row, mode: 'after' };
        return { el: card, mode: 'after' };
      }
    }
    return { el: document.querySelector('main') || document.body, mode: 'prepend' };
  }

  function render(d) {
    var f = d.forecast || {}, g = d.growth || {}, m = d.mtd || {}, a = d.ads || {};
    var trend = { faster: '↑ النمو بيسرع', slower: '↓ النمو بيهدى', steady: '→ النمو ثابت', 'new': '' }[g.trend] || '';
    var cls = (g.profit_week_pct || 0) >= 0 ? 'up' : 'dn';
    var box = document.createElement('div');
    box.className = 'vf';
    box.id = 'vf-box';
    box.innerHTML =
      '<h4>توقع آخر الشهر <small>يتحدّث كل يوم · باقي ' + d.days_left + ' يوم</small></h4>' +
      '<div class="g">' +
        '<div class="c"><div class="l">الربح المتوقع</div><div class="v">' + fmt(f.profit) + ' <span>د.ك</span></div>' +
          '<div class="r">بين ' + fmt(f.profit_low) + ' و ' + fmt(f.profit_high) + '</div></div>' +
        '<div class="c"><div class="l">الصافي بعد البيزات</div><div class="v">' + fmt(f.net_profit) + ' <span>د.ك</span></div>' +
          '<div class="r">بيزات متوقعة ' + fmt(f.bezat_kd) + ' د.ك</div></div>' +
        '<div class="c"><div class="l">المبيعات المتوقعة</div><div class="v">' + fmt(f.revenue) + ' <span>د.ك</span></div>' +
          '<div class="r">بين ' + fmt(f.revenue_low) + ' و ' + fmt(f.revenue_high) + '</div></div>' +
        '<div class="c"><div class="l">النمو الأسبوعي (الربح)</div><div class="v ' + cls + '">' + pct(g.profit_week_pct) + '</div>' +
          '<div class="r">' + trend + (g.prev_week_pct !== null && g.prev_week_pct !== undefined ? ' · الأسبوع اللي قبله ' + pct(g.prev_week_pct) : '') + '</div></div>' +
      '</div>' +
      '<div class="n">المحقق لحد الآن: ربح ' + fmt(m.profit) + ' د.ك من ' + fmt(m.revenue) + ' د.ك مبيعات (' + fmt(m.orders) + ' طلب). ' +
        'الحساب: متوسط آخر 7 أيام كاملة × نمو الأسبوع (بيهدى تدريجياً) × فرق أيام الأسبوع. الرقم الأقل = لو البيع ثبت، والأعلى = لو النمو كمّل بنفس السرعة.' +
        (a.usd_last7 ? ' الإعلانات آخر 7 أيام ' + fmt(a.usd_last7) + '$ (' + (a.profit_per_usd || '—') + ' د.ك ربح لكل دولار، للعلم: بيانات الإعلانات ناقصة بعض الأيام).' : '') +
      '</div>';
    var old = document.getElementById('vf-box');
    if (old) old.remove();
    var mp = mountPoint();
    if (mp.mode === 'inside') mp.el.appendChild(box);
    else if (mp.mode === 'after') mp.el.insertAdjacentElement('afterend', box);
    else mp.el.insertBefore(box, mp.el.firstChild);
  }

  function run(tries) {
    load().then(function (d) { css(); render(d); }).catch(function (e) {
      if (tries > 0) return setTimeout(function () { run(tries - 1); }, 1500); // page may still be logging in
      if (window.console) console.warn('vacuum forecast:', e && (e.message || e));
    });
  }

  // wait for the page to draw its cards first
  if (document.readyState === 'complete') setTimeout(function () { run(4); }, 800);
  else window.addEventListener('load', function () { setTimeout(function () { run(4); }, 800); });
})();

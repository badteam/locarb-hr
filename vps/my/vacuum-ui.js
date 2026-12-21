/* LoCarb Products & Vacuum: shared side menu, order summary tiles and settings tabs for the staff pages.
   Works on top of each page without changing how it loads data: it only rearranges and restyles what the page draws. */
(function () {
  if (window.__vxUI) return; window.__vxUI = true;
  var path = location.pathname;
  var PAGE = /vacuum-products/.test(path) ? 'products' : /vacuum-sales/.test(path) ? 'sales' : /vacuum-orders/.test(path) ? 'orders' : '';
  if (!PAGE) return;
  var $ = function (id) { return document.getElementById(id); };
  var ico = {
    orders: '<rect x="3" y="4" width="7" height="16" rx="2"></rect><rect x="14" y="4" width="7" height="10" rx="2"></rect>',
    products: '<path d="M3 7l9-4 9 4-9 4-9-4z"></path><path d="M3 12l9 4 9-4"></path><path d="M3 17l9 4 9-4"></path>',
    sales: '<path d="M4 20V10"></path><path d="M10 20V4"></path><path d="M16 20v-7"></path><path d="M22 20H2"></path>',
    settings: '<circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"></path>',
    shop: '<path d="M4 7h16l-1.5 12h-13z"></path><path d="M9 7a3 3 0 0 1 6 0"></path>',
    portal: '<rect x="3" y="3" width="7" height="7" rx="2"></rect><rect x="14" y="3" width="7" height="7" rx="2"></rect><rect x="3" y="14" width="7" height="7" rx="2"></rect><rect x="14" y="14" width="7" height="7" rx="2"></rect>'
  };
  function svg(k) { return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ico[k] + '</svg>'; }

  function build() {
    if (document.querySelector('.vx-side')) return;
    document.body.classList.add('vx');
    var side = document.createElement('aside');
    side.className = 'vx-side';
    side.setAttribute('aria-label', 'قائمة الفاكيوم');
    side.innerHTML =
      '<a class="vx-brand" href="/my/vacuum-orders/"><img src="https://locarbkw.com/images/lor.png" alt=""><span><b>لو كارب</b><small>برودكتس آند فاكيوم</small></span></a>' +
      '<a class="vx-nav" data-nav="orders" href="/my/vacuum-orders/">' + svg('orders') + 'الطلبات<span class="vx-count" id="vxNew" hidden></span></a>' +
      '<a class="vx-nav vx-money" data-nav="products" href="/my/vacuum-products/">' + svg('products') + 'المنتجات</a>' +
      (PAGE === 'sales' ? '<a class="vx-nav" data-nav="sales" href="/my/vacuum-sales/">' + svg('sales') + 'المبيعات</a><a class="vx-nav" href="/my/vacuum-history/">' + svg('orders') + 'سجل الطلبات والفواتير</a>' : '<a class="vx-nav" href="/my/vacuum-kitchen/">' + svg('products') + 'تجهيزات المطبخ</a>') +
      '<a class="vx-nav" data-nav="settings" href="/my/vacuum-orders/#settings">' + svg('settings') + 'الإعدادات</a>' +
      '<div class="vx-sep"></div>' +
      '<a class="vx-nav" href="https://locarbkw.com/vacuum" target="_blank" rel="noopener">' + svg('shop') + 'صفحة البيع</a>' +
      '<a class="vx-nav" href="/my/">' + svg('portal') + 'البوابة</a>' +
      (PAGE === 'orders' ? '<div class="vx-status" aria-live="polite"><span><i class="vx-dot" id="vxLiveDot"></i><b id="vxLive" style="font-weight:500">جاري الاتصال…</b></span><span><i class="vx-dot" id="vxPrnDot"></i><b id="vxPrn" style="font-weight:500">الطباعة</b></span></div>' : '');
    document.body.insertBefore(side, document.body.firstChild);
    if (PAGE === 'sales') { side.querySelectorAll('[data-nav="orders"],[data-nav="products"],[data-nav="settings"]').forEach(function (a) { a.remove(); }); side.querySelector('.vx-brand').setAttribute('href', '/my/vacuum-sales/'); }
    side.addEventListener('click', function (e) {
      var a = e.target.closest('[data-nav]'); if (!a || PAGE !== 'orders') return;
      var nav = a.dataset.nav, open = !!$('setForm');
      if (nav === 'settings' && !open && $('setBtn')) { e.preventDefault(); $('setBtn').click(); }
      if (nav === 'orders' && open && $('setBtn')) { e.preventDefault(); $('setBtn').click(); }
    });
    mark();
  }
  function mark() {
    var cur = PAGE === 'orders' && $('setForm') ? 'settings' : PAGE;
    document.querySelectorAll('.vx-nav[data-nav]').forEach(function (a) { if (a.dataset.nav === cur) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  }

  /* orders board: counts on top, live status in the menu */
  function n(sel) { return document.querySelectorAll(sel).length; }
  function tiles() {
    var cols = document.querySelector('#view .cols'); if (!cols) return;
    var nw = n('#view .col-new article.ko'), pr = n('#view .col-prep article.ko'), go = n('#view .col-ready article.ko') + n('#view .col-out article.ko');
    var hs = document.querySelector('#view details.hist summary'), m = hs && hs.textContent.match(/\((\d+) تم توصيله/);
    var html = '<div class="vx-tile hl"><span>جديد ينتظر</span><b class="num">' + nw + '</b></div>' +
      '<div class="vx-tile"><span>قيد التحضير</span><b class="num">' + pr + '</b></div>' +
      '<div class="vx-tile"><span>جاهز / مع المندوب</span><b class="num">' + go + '</b></div>' +
      '<div class="vx-tile"><span>توصّل اليوم</span><b class="num">' + (m ? m[1] : '0') + ' <small>طلب</small></b></div>';
    var box = $('vxTiles');
    if (!box) { box = document.createElement('section'); box.id = 'vxTiles'; box.className = 'vx-tiles'; box.setAttribute('aria-label', 'ملخص الطلبات'); }
    if (box.parentNode !== cols.parentNode || box.nextSibling !== cols) cols.parentNode.insertBefore(box, cols);
    if (box.innerHTML !== html) box.innerHTML = html;
    var c = $('vxNew'); if (c) { c.hidden = !nw; if (c.textContent !== String(nw)) c.textContent = nw; }
  }
  function status() {
    var lt = $('liveT'), l = $('vxLive'), ld = $('vxLiveDot');
    if (lt && l && l.textContent !== lt.textContent) l.textContent = lt.textContent;
    if (ld && lt) ld.classList.toggle('off', !/متصل/.test(lt.textContent));
    var pb = $('printBtn'), pn = $('prnBtn'), p = $('vxPrn'), pd = $('vxPrnDot');
    if (p && pb) {
      var on = pb.classList.contains('on'), t = (on ? 'طباعة تلقائية شغالة' : 'الطباعة التلقائية مقفولة') + (pn && /مباشرة/.test(pn.textContent) ? ' · مباشرة' : '');
      if (p.textContent !== t) p.textContent = t;
      if (pd) pd.classList.toggle('off', !on);
    }
  }

  /* settings: sections become tabs */
  var TAB = 'dlv';
  var TABS = [['dlv', 'التوصيل والاستلام', /مواعيد التوصيل|التوصيل|الاستلام/], ['pay', 'الدفع', /Tap|الدفع|رابط صفحة البيع/], ['sec', 'الحماية', /الروبوتات|Turnstile/]];
  function tabOf(fs) {
    var t = (fs.querySelector('legend') || {}).textContent || '';
    if (/قريباً/.test(t)) return 'none';
    if (/مواعيد التوصيل/.test(t)) return 'dlv';
    if (/الروبوتات|Turnstile/.test(t)) return 'sec';
    return 'pay';
  }
  function settingsTabs() {
    var f = $('setForm'); if (!f) return;
    var bar = f.querySelector('.vx-tabs');
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'vx-tabs'; bar.setAttribute('role', 'tablist'); bar.setAttribute('aria-label', 'أقسام الإعدادات');
      bar.innerHTML = TABS.map(function (t) { return '<button type="button" role="tab" data-tab="' + t[0] + '">' + t[1] + '</button>'; }).join('');
      f.insertBefore(bar, f.querySelector('fieldset'));
      bar.onclick = function (e) { var b = e.target.closest('[data-tab]'); if (b) { TAB = b.dataset.tab; settingsTabs(); } };
    }
    bar.querySelectorAll('[data-tab]').forEach(function (b) { var on = b.dataset.tab === TAB; if (b.getAttribute('aria-selected') !== String(on)) b.setAttribute('aria-selected', String(on)); });
    f.querySelectorAll('fieldset').forEach(function (fs) { var hide = tabOf(fs) !== TAB; if (fs.hidden !== hide) fs.hidden = hide; });
  }

  function tick() { build(); mark(); if (PAGE === 'orders') { tiles(); status(); settingsTabs(); } }
  function start() {
    tick();
    var v = $('view');
    if (v) new MutationObserver(function () { tick(); }).observe(v, { childList: true, subtree: true });
    setInterval(function () { if (PAGE === 'orders') status(); }, 2000);
    // arriving from another page's "الإعدادات" link
    if (PAGE === 'orders' && location.hash === '#settings') {
      var tries = 0, t = setInterval(function () {
        var b = $('setBtn');
        if ((b && !b.hidden && document.querySelector('#view .cols')) || ++tries > 40) { clearInterval(t); if (b && !b.hidden && !$('setForm')) b.click(); history.replaceState(null, '', location.pathname); }
      }, 250);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

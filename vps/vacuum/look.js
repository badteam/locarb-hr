/* LoCarb vacuum shop: calm look + one moving banner (Badr, 9 Dec 2026).
   Slide 1: a food photo with the main line and the "from" price. Slide 2: the quantity offer (built by deals.js, moved in here).
   Also softens the page: no green notice (the delivery note now sits next to "وقت التوصيل"), light section titles,
   quieter badges and chips. Loaded last. */
(function () {
  if (window.__vacLook) return; window.__vacLook = true;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var PHOTO = 'https://kuvccaqlyyskuvwoykbs.supabase.co/storage/v1/render/image/public/dish-photos/0a6849ed-dcc3-44f3-a8f8-58e678b62556/main.png?width=1100&height=760&resize=cover&quality=70';
  var css = document.createElement('style');
  css.textContent =
    '.notice{display:none!important}' +
    '.top h1{font-size:clamp(1.15rem,5.2vw,1.6rem)}' +
    /* banner */
    '.hero.lk{display:block;position:relative;margin-top:14px;padding:0;border-radius:24px;overflow:hidden;background:#1d1a15;color:#fff;min-height:0;box-shadow:none}' +
    '.lk-track{display:flex;direction:ltr;transition:transform .55s cubic-bezier(.2,.8,.2,1)}' +
    '.lk-s{flex:0 0 100%;min-width:0;position:relative;min-height:330px;display:flex}' +
    '.lk-food{background:#2a241c center/cover no-repeat}' +
    '.lk-food::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(20,16,10,0) 30%,rgba(20,16,10,.78) 100%)}' +
    '.lk-txt{position:relative;z-index:1;align-self:flex-end;padding:20px 20px 40px;display:grid;gap:6px;width:100%}' +
    '.lk-txt h2{margin:0;font-family:var(--display,inherit);font-weight:700;font-size:clamp(1.55rem,6.4vw,2.4rem);line-height:1.15;color:#fff}' +
    '.lk-txt p{margin:0;font-size:.95rem;opacity:.9;max-width:44ch}' +
    '.lk-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:6px}' +
    '.lk-price{font-size:.85rem;opacity:.95}.lk-price b{font-size:1.35rem;font-weight:800;margin:0 4px;font-variant-numeric:tabular-nums}' +
    '.lk-go{border:0;border-radius:14px;padding:11px 20px;background:#FF7700;color:#fff;font:inherit;font-weight:800;cursor:pointer;min-height:44px}' +
    '.lk-offer{background:#FFF1E2}.lk-offer .vdb{margin:0;border-radius:0;width:100%;min-height:330px;background:#FFF1E2;cursor:pointer}' +
    '.lk-offer .vdb::before{background:radial-gradient(circle at 85% 15%,#FFDDB8,transparent 60%)}' +
    '.lk-offer .vdb-t{padding-bottom:8px}.lk-offer .vdb-k{background:#FF7700;color:#fff}' +
    '.lk-offer .vdb h3 em{color:#E86A00;text-shadow:none}.lk-offer .vdb-cta{background:#FF7700}' +
    '.lk-dots{position:absolute;bottom:12px;left:0;right:0;display:flex;justify-content:center;gap:7px;z-index:3;pointer-events:none}' +
    '.lk-dots button{pointer-events:auto;width:8px;height:8px;padding:0;border:0;border-radius:5px;background:rgba(255,255,255,.55);box-shadow:0 0 0 1px rgba(0,0,0,.12);cursor:pointer;transition:width .3s}' +
    '.lk-dots button[aria-current="true"]{width:22px;background:#FF7700}' +
    '@media (max-width:760px){.lk-offer .vdb-t{padding:16px 18px 0;gap:6px}.lk-offer .vdb h3{font-size:1.5rem}.lk-offer .vdb p{font-size:.86rem}.lk-offer .vdb p.vdb-x{font-size:.72rem}.lk-offer .vdb-cta{padding:7px 14px}.lk-offer .vdb-s{height:175px}}' +
    '@media (min-width:761px){.lk-s{min-height:360px}.lk-txt{padding:28px 32px 44px}}' +
    '@media (prefers-reduced-motion:reduce){.lk-track{transition:none}}' +
    /* calmer page */
    '.reco{border:1px solid var(--line)!important}' +
    '.sec-div{background:none!important;color:var(--ink)!important;border-radius:0!important;padding:6px 2px 10px!important;border-bottom:1px solid var(--line);font-size:1.15rem}' +
    '.sec-div small{opacity:.7}' +
    '.chip[aria-pressed="true"]{background:rgba(255,119,0,.12);color:var(--orange-deep);border-color:var(--orange)}' +
    '.flip-tag{background:rgba(255,255,255,.9)!important;color:#16190F!important}' +
    '.best{background:#fff!important;color:#C25700!important;box-shadow:0 1px 4px rgba(0,0,0,.12)!important}' +
    '.when-note{display:block;margin:2px 0 4px;padding:8px 10px;border-radius:10px;background:#FFF4E6;color:#7A4A12;font-size:.8rem;font-weight:600;line-height:1.6}';
  document.head.appendChild(css);
  var mt = document.querySelector('meta[name="theme-color"]'); if (mt) mt.setAttribute('content', '#F4F6EE');

  var hero = document.querySelector('section.hero'), top = document.querySelector('header.top');
  if (!hero) return;
  var fp = document.getElementById('fromPrice');
  hero.className = 'hero lk'; hero.setAttribute('aria-roledescription', 'carousel'); hero.setAttribute('aria-label', 'LoCarb');
  hero.innerHTML =
    '<div class="lk-track">' +
      '<div class="lk-s lk-food" style="background-image:url(\'' + PHOTO + '\')"><div class="lk-txt">' +
        '<h2><span data-l="ar">أكل بيتي مطبوخ، جاهز بدقيقتين</span><span data-l="en">Home-cooked, ready in 2 minutes</span></h2>' +
        '<p><span data-l="ar">١٠٠ أو ١٥٠ أو ٢٠٠ جم بروتين وكارب. سخّنه دقيقتين بالمايكرويف وكُله.</span><span data-l="en">100, 150 or 200 g of protein and carbs. Two minutes in the microwave.</span></p>' +
        '<div class="lk-row"><span class="lk-price"><span data-l="ar">تبدأ من</span><span data-l="en">From</span><b id="lkFrom"></b><span data-l="ar">د.ك للوجبة</span><span data-l="en">KD a meal</span></span>' +
        '<button type="button" class="lk-go"><span data-l="ar">اطلب الحين</span><span data-l="en">Order now</span></button></div>' +
      '</div></div>' +
    '</div>' +
    '<div class="lk-dots" hidden></div>';
  var from = hero.querySelector('#lkFrom');
  if (fp) { fp.hidden = true; from.appendChild(fp); fp.hidden = false; fp.className = 'num'; }
  if (top && top.parentNode === hero.parentNode) top.parentNode.insertBefore(hero, top.nextSibling);
  var track = hero.querySelector('.lk-track'), dots = hero.querySelector('.lk-dots');
  function toMenu() { var g = document.querySelector('.filters') || document.getElementById('grid'); if (g) g.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); }
  hero.querySelector('.lk-go').onclick = toMenu;

  var cur = 0, n = 1, timer = null, paused = false;
  function go(i) {
    cur = (i + n) % n; track.style.transform = 'translateX(' + (-cur * 100) + '%)';
    dots.querySelectorAll('button').forEach(function (b, j) { b.setAttribute('aria-current', j === cur ? 'true' : 'false'); });
    track.querySelectorAll('.lk-s').forEach(function (s, j) { s.setAttribute('aria-hidden', j === cur ? 'false' : 'true'); });
  }
  function start() { clearInterval(timer); if (!reduce && n > 1) timer = setInterval(function () { if (!paused && !document.hidden) go(cur + 1); }, 6000); }
  function addOffer(v) {
    if (n > 1) return;
    var s = document.createElement('div'); s.className = 'lk-s lk-offer'; s.dir = document.documentElement.dir || 'rtl';
    s.appendChild(v); track.appendChild(s); n = 2;
    try {   // 9/12 quantity gift line on the offer slide
      fetch('https://kuvccaqlyyskuvwoykbs.supabase.co/rest/v1/rpc/bezat_qty_bonus_cfg', { method: 'POST', headers: { apikey: 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_', Authorization: 'Bearer sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_', 'Content-Type': 'application/json' }, body: '{}' })
        .then(function (r) { return r.ok ? r.json() : null; }).then(function (q) {
          if (!q || !q.on) return; var t = v.querySelector('.vdb-t p'); if (!t) return;
          var pts = Number(q.points).toLocaleString('en-US');
          var p = document.createElement('p'); p.className = 'vdb-qb'; p.style.fontWeight = '800';
          p.innerHTML = '<span data-l="ar">ومن ' + q.meals + ' وجبة وفوق تاخذ ' + pts + ' بيزة هدية لطلبك الياي.</span><span data-l="en">And from ' + q.meals + ' meals you get ' + pts + ' Bezat for your next order.</span>';
          t.insertAdjacentElement('afterend', p);
        }).catch(function () {});
    } catch (e) {}
    hero.querySelector('.lk-food').dir = s.dir;
    dots.innerHTML = '<button type="button" aria-label="1"></button><button type="button" aria-label="2"></button>'; dots.hidden = false;
    dots.onclick = function (e) { var b = e.target.closest('button'); if (!b) return; go([].indexOf.call(dots.children, b)); start(); };
    go(0); start();
  }
  hero.querySelector('.lk-food').dir = document.documentElement.dir || 'rtl';
  var have = document.querySelector('.vdb');
  if (have) addOffer(have);
  else {
    var mo = new MutationObserver(function () { var v = document.querySelector('.vdb'); if (v && !hero.contains(v)) { mo.disconnect(); addOffer(v); } });
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(function () { mo.disconnect(); }, 15000);
  }
  hero.addEventListener('mouseenter', function () { paused = true; }); hero.addEventListener('mouseleave', function () { paused = false; });
  var x0 = null;
  hero.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; paused = true; }, { passive: true });
  hero.addEventListener('touchend', function (e) { paused = false; if (x0 == null || n < 2) return; var dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) { go(cur + 1); start(); } }, { passive: true });
})();

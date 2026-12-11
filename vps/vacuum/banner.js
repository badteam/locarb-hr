/* LoCarb vacuum shop: animated hero banner ("one minute in the microwave").
   Loaded by /vacuum/ after the page. Rebuilds the existing .hero section: text on one side, a small
   kitchen scene on the other. The man takes a vacuum pouch from the fridge, puts it in the microwave,
   the timer counts down from 1:00, the pouch puffs up, ding, the woman takes out a hot plate.
   Plays once when seen; tapping the microwave plays it again. */
(function () {
  if (window.__vacBanner) return; window.__vacBanner = true;
  var hero = document.querySelector('section.hero'); if (!hero) return;
  var P = '/images/mascots/';
  var BG = 'https://kuvccaqlyyskuvwoykbs.supabase.co/storage/v1/render/image/public/dish-photos/0a6849ed-dcc3-44f3-a8f8-58e678b62556/main.png?width=900&height=600&resize=cover&quality=60';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var css = [
    '.hero.vb{background:#16190F!important;color:#F4F6EE!important;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr)!important;gap:8px 18px!important;padding:22px 24px 0!important;min-height:300px;align-items:end!important}',
    '.hero.vb::after{display:none}',
    '.vb-bg{position:absolute;inset:-30px;z-index:-2;background:#16190F center/cover no-repeat;filter:blur(16px) saturate(1.15);opacity:.42;transform:scale(1.08)}',
    '.vb-shade{position:absolute;inset:0;z-index:-1;background:linear-gradient(var(--vbdir,90deg),rgba(22,25,15,.94) 0%,rgba(22,25,15,.78) 48%,rgba(22,25,15,.25) 100%)}',
    '.vb-text{align-self:center;padding-bottom:22px;display:grid;gap:8px;min-width:0}',
    '.vb-kick{display:inline-flex;align-items:center;gap:6px;width:max-content;max-width:100%;font-size:.8rem;font-weight:700;color:#16190F;background:#FF7700;border-radius:999px;padding:4px 12px}',
    '.hero.vb h2.vb-h{margin:0;font-family:var(--display);font-weight:400;font-size:clamp(1.7rem,4.2vw,2.6rem);line-height:1.08;color:#F4F6EE}',
    '.hero.vb h2.vb-h em{font-style:normal;color:#FF7700}',
    '.hero.vb .vb-sub{margin:0;font-size:1rem;font-weight:700;color:#F4F6EE;opacity:.95}',
    '.hero.vb .vb-text p{margin:0;opacity:.8;max-width:46ch;color:#F4F6EE}',
    '.vb-row{display:flex;gap:10px 14px;align-items:center;flex-wrap:wrap;margin-top:4px}',
    '.hero.vb .vb-row .price-tag{display:flex;align-items:baseline;gap:6px;text-align:start;font-size:2rem;color:#FF7700}',
    '.hero.vb .vb-row .price-tag small{display:inline;margin:0;font-size:.78rem;color:#F4F6EE;opacity:.8}',
    '.hero.vb .steps li{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.16);color:#F4F6EE}',
    '.vb-scene{position:relative;height:290px;min-width:0;cursor:pointer;-webkit-tap-highlight-color:transparent}',
    '.vb-stage{position:absolute;bottom:0;left:50%;width:460px;height:290px;transform-origin:50% 100%;direction:ltr}',
    '.vb-stage *{box-sizing:border-box}',
    /* fridge */
    '.vb-fridge{position:absolute;left:6px;bottom:0;width:86px;height:200px;border-radius:12px 12px 4px 4px;background:linear-gradient(90deg,#DCE3D3,#F4F6EE 55%,#C9D1BF);box-shadow:inset 0 0 0 2px rgba(0,0,0,.08)}',
    '.vb-fridge::before{content:"";position:absolute;left:0;right:0;top:64px;height:2px;background:rgba(0,0,0,.15)}',
    '.vb-fdoor{position:absolute;inset:66px 0 0 0;border-radius:0 0 4px 4px;background:linear-gradient(90deg,#E6ECDD,#FFFFFF 60%,#D5DCCB);transform-origin:100% 50%;transition:transform .45s cubic-bezier(.2,.8,.2,1);box-shadow:inset 0 0 0 2px rgba(0,0,0,.06)}',
    '.vb-fdoor::after{content:"";position:absolute;right:8px;top:14px;width:5px;height:38px;border-radius:3px;background:#9AA38C}',
    '.vb-fridge .vb-glow{position:absolute;inset:68px 4px 4px;background:radial-gradient(circle at 50% 30%,#FFF7C2,#E9F0FF 70%);border-radius:4px}',
    '.vb-open .vb-fdoor{transform:perspective(400px) rotateY(75deg)}',
    /* counter + microwave */
    '.vb-counter{position:absolute;left:200px;right:0;bottom:0;height:78px;border-radius:8px 8px 0 0;background:linear-gradient(#3B4230,#2A2F22);box-shadow:inset 0 3px 0 #5C6352}',
    '.vb-mw{position:absolute;left:228px;bottom:78px;width:150px;height:92px;border-radius:10px;background:linear-gradient(#ECEFE6,#C9D1BF);box-shadow:0 6px 14px -6px rgba(0,0,0,.6)}',
    '.vb-win{position:absolute;left:9px;top:10px;width:96px;height:72px;border-radius:6px;background:#11140C;overflow:hidden}',
    '.vb-win::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 50% 60%,rgba(255,200,80,.0),transparent 70%);transition:background .3s}',
    '.vb-on .vb-win::after{background:radial-gradient(circle at 50% 60%,rgba(255,196,80,.85),rgba(255,140,30,.25) 70%)}',
    '.vb-tray{position:absolute;left:14px;right:14px;bottom:8px;height:6px;border-radius:50%;background:rgba(255,255,255,.18)}',
    '.vb-pouch{position:absolute;left:24px;bottom:12px;width:48px;height:30px;border-radius:7px;background:linear-gradient(90deg,#E0782A 0 55%,#F7F2E6 55%);box-shadow:inset 0 0 0 2px rgba(255,255,255,.55),0 0 0 1px rgba(0,0,0,.2);opacity:0;transform:scale(.9);transition:opacity .2s,transform 2.4s ease-in}',
    '.vb-in .vb-pouch{opacity:1}',
    '.vb-on .vb-pouch{transform:scale(1.18,1.32) rotate(-2deg);border-radius:14px}',
    '.vb-pop .vb-pouch{transition:opacity .15s;opacity:0}',
    '.vb-door{position:absolute;left:4px;top:5px;width:106px;height:82px;border-radius:8px;border:4px solid #D9DFD0;transform-origin:0 50%;transition:transform .4s cubic-bezier(.2,.8,.2,1);pointer-events:none}',
    '.vb-door::after{content:"";position:absolute;right:-1px;top:16px;width:4px;height:42px;border-radius:2px;background:#9AA38C}',
    '.vb-dopen .vb-door{transform:perspective(380px) rotateY(-100deg)}',
    '.vb-panel{position:absolute;right:8px;top:10px;width:32px;display:grid;gap:5px;justify-items:center}',
    '.vb-led{width:34px;padding:2px 0;border-radius:4px;background:#0E1209;color:#7CFF7C;font:700 11px/1.2 "Courier New",monospace;text-align:center;letter-spacing:.5px}',
    '.vb-done .vb-led{animation:vbBlink .35s steps(1) 4}',
    '@keyframes vbBlink{50%{opacity:0}}',
    '.vb-knob{width:13px;height:13px;border-radius:50%;background:#9AA38C}',
    '.vb-btn{width:20px;height:7px;border-radius:3px;background:#FF7700}',
    /* plate steam + ding */
    '.vb-ding{position:absolute;left:262px;bottom:178px;font:700 13px/1 var(--body);color:#16190F;background:#FFD24A;border-radius:999px;padding:5px 10px;opacity:0;transform:translateY(8px) scale(.8);transition:all .25s}',
    '.vb-done .vb-ding{opacity:1;transform:none}',
    '.vb-bubble{position:absolute;left:104px;top:4px;max-width:230px;width:max-content;font:700 14px/1.3 var(--body);color:#16190F;background:#fff;border-radius:14px;padding:7px 12px;opacity:0;transform:translateY(6px);transition:all .3s;text-align:center}',
    '.vb-bubble::after{content:"";position:absolute;left:24px;bottom:-7px;border:7px solid transparent;border-top-color:#fff;border-bottom:0}',
    '.vb-bubble.on{opacity:1;transform:none}',
    /* characters */
    '.vb-ch{position:absolute;bottom:0;transition:transform .8s cubic-bezier(.4,.1,.2,1),opacity .3s}',
    '.vb-ch img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:bottom;transition:opacity .18s;-webkit-user-drag:none;user-select:none}',
    '.vb-man{left:0;width:140px;height:212px;transform:translateX(30px) translateY(12px);opacity:0;z-index:3}',
    '.vb-s1 .vb-man{opacity:1;transform:translateX(30px)}',
    '.vb-s2 .vb-man{opacity:1;transform:translateX(118px)}',
    '.vb-man .vb-a{transition:opacity .18s,transform .25s}.vb-s2 .vb-man .vb-a{transform:scaleX(-1)}',
    '.vb-woman{left:342px;width:136px;height:204px;transform:translateX(140px);opacity:0;z-index:3}',
    '.vb-done .vb-woman{opacity:1;transform:none}',
    '.vb-alt{opacity:0}',
    '.vb-swap .vb-woman .vb-a, .vb-cheer .vb-man .vb-a{opacity:0}',
    '.vb-swap .vb-woman .vb-alt, .vb-cheer .vb-man .vb-alt{opacity:1}',
    '.vb-cheer .vb-man{animation:vbHop .5s ease-out 2}',
    '@keyframes vbHop{50%{transform:translateX(118px) translateY(-10px)}}',
    '.vb-steam{position:absolute;left:376px;bottom:150px;width:40px;height:40px;opacity:0;transition:opacity .4s;z-index:4;pointer-events:none}',
    '.vb-swap .vb-steam{opacity:1}',
    '.vb-steam i{position:absolute;bottom:0;width:6px;height:22px;border-radius:6px;background:rgba(255,255,255,.75);filter:blur(1.5px);animation:vbSteam 1.6s ease-out infinite}',
    '.vb-steam i:nth-child(1){left:6px}.vb-steam i:nth-child(2){left:17px;animation-delay:.5s}.vb-steam i:nth-child(3){left:28px;animation-delay:1s}',
    '@keyframes vbSteam{0%{transform:translateY(8px) scaleY(.6);opacity:0}30%{opacity:1}100%{transform:translateY(-26px) scaleY(1.2) translateX(4px);opacity:0}}',
    '.vb-tap{position:absolute;right:6px;top:6px;font-size:.72rem;font-weight:600;color:#F4F6EE;opacity:.6}',
    '@media (max-width:760px){.hero.vb{grid-template-columns:1fr!important;padding:20px 18px 0!important}.vb-text{padding-bottom:4px}.vb-scene{height:230px}.vb-shade{background:linear-gradient(180deg,rgba(22,25,15,.94),rgba(22,25,15,.7) 60%,rgba(22,25,15,.4))}}',
    '@media (prefers-reduced-motion:reduce){.vb-stage *{transition:none!important;animation:none!important}}'
  ].join('');
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // keep the original content (both languages, price span) and rearrange it
  var textBox = hero.querySelector(':scope > div:not(.price-tag)');
  var price = hero.querySelector('.price-tag');
  var oldH = textBox && textBox.querySelector('h2');
  var steps = textBox && textBox.querySelector('.steps');
  var para = textBox && textBox.querySelector('p');
  hero.classList.add('vb');

  var bg = document.createElement('div'); bg.className = 'vb-bg'; bg.style.backgroundImage = 'url("' + BG + '")';
  var shade = document.createElement('div'); shade.className = 'vb-shade';
  hero.insertBefore(shade, hero.firstChild); hero.insertBefore(bg, hero.firstChild);

  var t = document.createElement('div'); t.className = 'vb-text';
  t.innerHTML =
    '<span class="vb-kick">⏱ <span data-l="ar">سخّنها دقيقة وكُلها</span><span data-l="en">Heat 1 minute and eat</span></span>' +
    '<h2 class="vb-h"><span data-l="ar">أكل بيتي مطبوخ… <em>جاهز بدقيقة</em></span><span data-l="en">Home-cooked meals… <em>ready in a minute</em></span></h2>';
  if (oldH) { var sub = document.createElement('div'); sub.className = 'vb-sub'; sub.innerHTML = oldH.innerHTML; t.appendChild(sub); oldH.remove(); }
  if (para) t.appendChild(para);
  var row = document.createElement('div'); row.className = 'vb-row';
  if (price) row.appendChild(price);
  if (steps) { steps.style.marginTop = '0'; row.appendChild(steps); }
  t.appendChild(row);
  if (textBox) textBox.replaceWith(t); else hero.appendChild(t);

  var scene = document.createElement('div'); scene.className = 'vb-scene'; scene.setAttribute('role', 'img');
  scene.setAttribute('aria-label', 'شخصيات لو كارب تسخّن كيس الفاكيوم في الميكروويف دقيقة واحدة');
  scene.innerHTML =
    '<div class="vb-stage">' +
      '<div class="vb-fridge"><div class="vb-glow"></div><div class="vb-fdoor"></div></div>' +
      '<div class="vb-counter"></div>' +
      '<div class="vb-mw"><div class="vb-win"><div class="vb-tray"></div><div class="vb-pouch"></div></div><div class="vb-door"></div>' +
        '<div class="vb-panel"><div class="vb-led">1:00</div><div class="vb-knob"></div><div class="vb-btn"></div></div></div>' +
      '<div class="vb-ding">دِنْغ!</div>' +
      '<div class="vb-bubble"></div>' +
      '<div class="vb-ch vb-man"><img class="vb-a" alt="" src="' + P + (window.VB_MAN || 'vac-man-pouch') + '.webp"><img class="vb-alt" alt="" src="' + P + 'vac-man-cheer.webp"></div>' +
      '<div class="vb-ch vb-woman"><img class="vb-a" alt="" src="' + P + 'vac-woman-reach.webp"><img class="vb-alt" alt="" src="' + P + 'vac-woman-plate.webp"></div>' +
      '<div class="vb-steam"><i></i><i></i><i></i></div>' +
    '</div>';
  hero.appendChild(scene);
  var stage = scene.querySelector('.vb-stage'), led = scene.querySelector('.vb-led'), bubble = scene.querySelector('.vb-bubble');

  function fit() {
    var w = scene.clientWidth, h = scene.clientHeight, s = Math.min(1, w / 500, h / 290);
    stage.style.transform = 'translateX(-50%) scale(' + s + ')';
    hero.style.setProperty('--vbdir', getComputedStyle(document.documentElement).direction === 'rtl' ? '270deg' : '90deg');
  }
  fit(); addEventListener('resize', fit);
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(scene);
  new MutationObserver(fit).observe(document.documentElement, { attributes: true, attributeFilter: ['dir', 'lang'] });

  var en = function () { return document.documentElement.lang === 'en'; };
  function say(ar, enTxt) { bubble.textContent = en() ? enTxt : ar; bubble.dir = en() ? 'ltr' : 'rtl'; var dg = stage.querySelector('.vb-ding'); if (dg) dg.textContent = en() ? 'Ding!' : 'دِنْغ!'; bubble.classList.add('on'); }
  var timers = [], running = false;
  function at(ms, fn) { timers.push(setTimeout(fn, ms)); }
  var ALL = ['vb-open', 'vb-s1', 'vb-s2', 'vb-in', 'vb-dopen', 'vb-on', 'vb-done', 'vb-pop', 'vb-swap', 'vb-cheer'];
  function set() { for (var i = 0; i < arguments.length; i++) stage.classList.add(arguments[i]); }
  function unset() { for (var i = 0; i < arguments.length; i++) stage.classList.remove(arguments[i]); }
  function finalState() {
    timers.forEach(clearTimeout); timers = [];
    stage.className = 'vb-stage vb-s2 vb-done vb-pop vb-dopen vb-swap vb-cheer';
    led.textContent = '0:00'; say('جاهز بدقيقة!', 'Ready in a minute!');
  }
  function play() {
    if (running) return; running = true;
    timers.forEach(clearTimeout); timers = [];
    ALL.forEach(function (c) { stage.classList.remove(c); }); bubble.classList.remove('on'); led.textContent = '1:00';
    at(50, function () { set('vb-open'); });
    at(400, function () { set('vb-s1'); say('يوعان؟ عندي فاكيوم!', 'Hungry? Grab a pouch!'); });
    at(1300, function () { unset('vb-open'); set('vb-s2'); bubble.classList.remove('on'); });
    at(2150, function () { set('vb-dopen'); });
    at(2450, function () { set('vb-in'); });
    at(2750, function () { unset('vb-dopen'); });
    at(3050, function () {
      set('vb-on'); say('بكيسه… دقيقة وحدة بس', 'In the bag, just 1 minute');
      var n = 60, step = setInterval(function () {
        n -= 2; if (n < 0) n = 0;
        led.textContent = '0:' + String(n).padStart(2, '0');
        if (!n) clearInterval(step);
      }, 85);
      timers.push(step);
    });
    at(5700, function () { unset('vb-on'); set('vb-done'); bubble.classList.remove('on'); });
    at(6200, function () { set('vb-dopen', 'vb-pop'); });
    at(6550, function () { set('vb-swap'); });
    at(6900, function () { set('vb-cheer'); say('جاهز بدقيقة!', 'Ready in a minute!'); running = false; });
  }

  if (reduce) { finalState(); return; }
  var seen = false;
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting && !seen) { seen = true; io.disconnect(); setTimeout(play, 350); } }); }, { threshold: .45 });
    io.observe(scene);
  } else play();
  scene.addEventListener('click', function () { running = false; play(); });
})();

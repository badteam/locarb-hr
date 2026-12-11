/* LoCarb mascots: scenes for locarbkw.com and /links */
(function () {
  var P = '/images/mascots/';
  var doc = document.documentElement;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var small = function () { return innerWidth < 760; };
  var rtl = function () { return getComputedStyle(doc).direction === 'rtl'; };

  var css = [
    'html,body{overflow-x:clip}',
    '.lcm{position:absolute;z-index:3;pointer-events:none}',
    '.lcm-clip{overflow:hidden}',
    '.lcm-act{position:absolute;left:0;bottom:0;width:100%;height:100%;transform-origin:50% 100%}',
    '.lcm-act img{display:block;width:100%;height:100%;object-fit:contain;object-position:bottom;pointer-events:auto;cursor:pointer;-webkit-user-drag:none;user-select:none}',
    '.lcm-flip .lcm-act img{transform:scaleX(-1)}',
    '.lcm-wait .lcm-act{transform:translateY(105%)}',
    '.lcm-side.lcm-wait .lcm-act{transform:translateX(var(--out,-110%))}',
    '@keyframes lcmRise{from{transform:translateY(105%)}to{transform:none}}',
    '@keyframes lcmSide{from{transform:translateX(var(--out,-110%))}to{transform:none}}',
    '@keyframes lcmSideOut{from{transform:none}to{transform:translateX(var(--out,-110%))}}',
    '@keyframes lcmLunge{0%,100%{transform:none}40%{transform:translateX(var(--l,18px)) rotate(var(--r,4deg))}55%{transform:translateX(var(--l,18px)) rotate(var(--r,4deg))}}',
    '@keyframes lcmPoke{0%,100%{transform:none}30%{transform:translateX(var(--k,6px)) scale(.95)}60%{transform:scale(1.04)}}',
    '@keyframes lcmPull{0%,100%{transform:none}50%{transform:translateX(var(--b,-8px)) rotate(var(--br,-5deg))}}',
    '@keyframes lcmTug{0%,100%{transform:none}50%{transform:translateX(var(--t,-12px))}}',
    '@keyframes lcmChew{0%,100%{transform:none}50%{transform:translateY(3%) scale(1.02)}}',
    '@keyframes lcmWave{0%,100%{transform:none}25%{transform:rotate(-5deg)}75%{transform:rotate(4deg)}}',
    '@keyframes lcmRun{from{transform:translateX(-120%)}to{transform:translateX(var(--run,110vw))}}',
    '.lcm-poked{animation:lcmPoke .55s ease-out}',
    '.lcm-tug{animation:lcmTug .9s ease-in-out 2}',
    '@media (prefers-reduced-motion:reduce){.lcm-act{animation:none!important;transform:none!important}.lcm-run{display:none}}',
    /* links page: new poses for the existing characters */
    '.hero .man{width:142px!important;bottom:-96px!important}',
    '.woman{width:100px!important;top:-152px!important}',
    '@media (max-width:380px){.hero .man{width:124px!important;bottom:-84px!important}}'
  ].join('');
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  function play(el, anim) { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = anim; }
  function onSeen(el, fn, thr) {
    if (!('IntersectionObserver' in window)) { fn(); return; }
    var done = false;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting && !done) { done = true; io.disconnect(); fn(); } });
    }, { threshold: thr || 0.5 });
    io.observe(el);
  }

  // Build a character. o: host, img, ratio, h (px), style (css text), clip, side, flipWhenLtr
  function make(o) {
    var w = Math.round(o.h * o.ratio);
    var box = document.createElement('div');
    box.className = 'lcm' + (o.clip ? ' lcm-clip' : '') + (o.side ? ' lcm-side' : '') + (o.cls ? ' ' + o.cls : '');
    box.setAttribute('aria-hidden', 'true');
    box.style.cssText = 'width:' + w + 'px;height:' + (o.boxH || o.h) + 'px;' + (o.style || '');
    var act = document.createElement('div'); act.className = 'lcm-act';
    act.style.height = o.h + 'px'; act.style.bottom = (o.imgBottom || 0) + 'px';
    var img = document.createElement('img'); img.src = P + o.img + '.webp'; img.alt = ''; img.draggable = false;
    img.width = w; img.height = o.h;
    act.appendChild(img); box.appendChild(act);
    var setFlip = function () { box.classList.toggle('lcm-flip', !!o.flipWhenLtr && !rtl()); };
    setFlip();
    new MutationObserver(setFlip).observe(doc, { attributes: true, attributeFilter: ['dir', 'lang'] });
    if (getComputedStyle(o.host).position === 'static') o.host.style.position = 'relative';
    o.host.appendChild(box);
    box.act = act; box.img = img;
    img.addEventListener('click', function () { play(act, 'lcmWave .6s ease-in-out'); });
    return box;
  }
  // toward content: in RTL the character sits on the left, so "toward content" is +x
  var inward = function (px) { return (rtl() ? px : -px) + 'px'; };

  /* ---------------- main site ---------------- */
  var hero = document.getElementById('top');
  if (hero && document.getElementById('meal-plans')) {

    // 2) plans: man raising the fork, peeking over the top edge
    var plans = document.getElementById('meal-plans');
    var h2 = small() ? 220 : 270, show2 = small() ? 118 : 150;
    var m2 = make({ host: plans, img: 'man-raise', ratio: .534, h: h2, boxH: show2, imgBottom: show2 - h2, clip: true,
      style: 'bottom:100%;inset-inline-end:7%' });
    if (!reduce) { m2.classList.add('lcm-wait'); onSeen(m2, function () { m2.classList.remove('lcm-wait'); play(m2.act, 'lcmRise .9s cubic-bezier(.2,.8,.2,1) both'); }, .9); }

    // 3) why: woman pulling the list in with her band
    var why = document.getElementById('why-locarb');
    if (why) {
      var hw = small() ? 150 : 210;
      var w3 = make({ host: why, img: 'woman-pull', ratio: .695, h: hw, side: true, flipWhenLtr: true,
        style: 'top:' + (small() ? 18 : 40) + 'px;inset-inline-end:' + (small() ? '-14px' : '2%') });
      var items = why.querySelectorAll('.why-item');
      if (!reduce) {
        w3.classList.add('lcm-wait');
        w3.act.style.setProperty('--out', rtl() ? '-115%' : '115%');
        onSeen(w3, function () {
          w3.classList.remove('lcm-wait');
          play(w3.act, 'lcmSide .7s cubic-bezier(.2,.8,.2,1) both');
          setTimeout(function () {
            w3.act.style.setProperty('--b', inward(-10)); w3.act.style.setProperty('--br', rtl() ? '-6deg' : '6deg');
            play(w3.act, 'lcmPull .9s ease-in-out 2');
            for (var i = 0; i < items.length; i++) (function (el, k) {
              el.style.setProperty('--t', inward(-14));
              setTimeout(function () { play(el, 'lcmTug .9s ease-in-out 2'); }, k * 90);
            })(items[i], i);
          }, 750);
        }, .4);
      }
    }

    // 4) order section: man eating, rising from the bottom edge
    var order = document.getElementById('ordering-channels');
    if (order) {
      var h4 = small() ? 170 : 240;
      var m4 = make({ host: order, img: 'man-eat', ratio: .625, h: h4, style: 'bottom:-' + Math.round(h4 * .22) + 'px;inset-inline-end:3%' });
      if (!reduce) {
        m4.classList.add('lcm-wait');
        onSeen(order, function () {
          m4.classList.remove('lcm-wait');
          play(m4.act, 'lcmRise .9s cubic-bezier(.2,.8,.2,1) both');
          setTimeout(function () { play(m4.act, 'lcmChew .35s ease-in-out 4'); }, 950);
        }, .35);
      }
    }

    // 5) branches: woman waving over the top edge of the map
    var map = document.getElementById('map');
    if (map && map.parentElement) {
      var h5 = small() ? 200 : 250, show5 = small() ? 100 : 122;
      var w5 = make({ host: map.parentElement, img: 'woman-wave', ratio: .391, h: h5, boxH: show5, imgBottom: show5 - h5, clip: true });
      var place = function () {
        w5.style.top = (map.offsetTop - w5.offsetHeight) + 'px';
        w5.style.left = (rtl() ? map.offsetLeft + 26 : map.offsetLeft + map.offsetWidth - w5.offsetWidth - 26) + 'px';
      };
      place(); addEventListener('resize', place); addEventListener('load', place);
      if ('ResizeObserver' in window) new ResizeObserver(place).observe(map);
      new MutationObserver(place).observe(doc, { attributes: true, attributeFilter: ['dir'] });
      if (!reduce) {
        w5.classList.add('lcm-wait');
        onSeen(w5, function () {
          w5.classList.remove('lcm-wait');
          play(w5.act, 'lcmRise .9s cubic-bezier(.2,.8,.2,1) both');
          setTimeout(function () { play(w5.act, 'lcmWave .6s ease-in-out 2'); }, 950);
        }, .9);
      }
    }

    // 6) footer: woman jogging across
    var foot = document.querySelector('footer.foot');
    if (foot && !reduce) addRunner(foot, small() ? 74 : 96, 'top:6px');
  }

  /* ---------------- links page ---------------- */
  var lman = document.getElementById('man'), lwoman = document.getElementById('woman');
  if (lman && lwoman && !document.getElementById('meal-plans')) {
    lman.src = P + 'man-raise.webp'; lman.removeAttribute('width'); lman.removeAttribute('height');
    lwoman.src = P + 'woman-wave.webp'; lwoman.removeAttribute('width'); lwoman.removeAttribute('height');

    // jogger across the bottom of the page
    var page = document.querySelector('.page');
    if (page && !reduce) {
      var lane = document.createElement('div');
      lane.style.cssText = 'position:relative;height:90px;overflow:hidden;margin-inline:-16px';
      var footEl = page.querySelector('.foot');
      page.insertBefore(lane, footEl || null);
      addRunner(lane, 86, 'bottom:0');
    }
  }

  function addRunner(host, h, pos) {
    var r = make({ host: host, img: 'woman-run', ratio: .668, h: h, cls: 'lcm-run', style: 'left:0;' + pos });
    if (getComputedStyle(host).overflow === 'visible') host.style.overflow = 'hidden';
    r.act.style.transform = 'translateX(-120%)';
    var run = function () {
      r.act.style.setProperty('--run', (host.clientWidth + 40) + 'px');
      play(r.act, 'lcmRun ' + Math.max(2.6, host.clientWidth / 260) + 's linear both');
    };
    onSeen(host, run, .3);
    r.img.addEventListener('click', run);
  }
})();

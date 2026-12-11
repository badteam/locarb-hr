/* LoCarb Products & Vacuum: rotating headline in the hero banner.
   Runs after banner.js. Cycles the kicker, headline and sub-line through the shop's sections
   (vacuum meals, mix your way, desserts, snacks, sauces, frozen); "تسوّق" jumps to that section's filter.
   Also adds the "مكس بمزاجك" filter chip (protein alone + carb alone, menu rows with cat = 'mix'). */
(function () {
  if (window.__vacSlides) return; window.__vacSlides = true;

  // "Mix your way" chip, next to the meal chips
  (function addMixChip() {
    var bar = document.querySelector('.filters');
    if (!bar) { setTimeout(addMixChip, 300); return; }
    if (bar.querySelector('.chip[data-f="mix"]')) return;
    var b = document.createElement('button');
    b.className = 'chip'; b.type = 'button'; b.dataset.f = 'mix'; b.setAttribute('aria-pressed', 'false');
    b.innerHTML = '<span data-l="ar">🥗 مكس بمزاجك</span><span data-l="en">🥗 Mix your way</span>';
    var after = bar.querySelector('.chip[data-f="fish"]') || bar.querySelector('.chip[data-f="beef"]');
    if (after && after.nextSibling) bar.insertBefore(b, after.nextSibling); else bar.appendChild(b);
  })();

  // In "All": meals first, then a divider, then the mix items (protein alone / carb alone)
  (function mixDivider() {
    var grid = document.getElementById('grid');
    if (!grid) { setTimeout(mixDivider, 300); return; }
    var st = document.createElement('style');
    st.textContent = '.mix-div{grid-column:1/-1;display:flex;align-items:center;gap:12px;margin:18px 0 4px;padding:14px 16px;border-radius:18px;background:#16190F;color:#F4F6EE}' +
      '.mix-div b{font-size:1.15rem}.mix-div small{display:block;opacity:.75;font-size:.82rem;font-weight:500}';
    document.head.appendChild(st);
    function isMix(card) { var h = card.querySelector('h3'); return h && /— (بروتين|كارب)|— (Protein|Carb)/.test(h.textContent); }
    function place() {
      var all = document.querySelector('.chip[data-f="all"][aria-pressed="true"]');
      var old = grid.querySelector('.mix-div');
      var first = all ? Array.prototype.filter.call(grid.querySelectorAll('.card'), isMix)[0] : null;
      if (!first) { if (old) old.remove(); return; }
      if (old && old.nextElementSibling === first) return;
      if (old) old.remove();
      var d = document.createElement('div'); d.className = 'mix-div';
      d.innerHTML = '<span style="font-size:1.6rem">🥗</span><span><b><span data-l="ar">مكس بمزاجك</span><span data-l="en">Mix your way</span></b>' +
        '<small><span data-l="ar">اختار البروتين لوحده والكارب لوحده، بنفس سعر الوجبة ونفس العرض</span><span data-l="en">Pick the protein and the carb separately, same price and same offer</span></small></span>';
      grid.insertBefore(d, first);
    }
    new MutationObserver(function () { place(); }).observe(grid, { childList: true });
    document.addEventListener('click', function (e) { if (e.target.closest('.chip')) setTimeout(place, 0); });
    place();
  })();

  var box = document.querySelector('.hero.vb .vb-text'); if (!box) return;
  var kick = box.querySelector('.vb-kick'), head = box.querySelector('h2.vb-h'), sub = box.querySelector('.vb-sub'), para = box.querySelector('p');
  if (!kick || !head) return;
  var S = [
    { f: 'all', k: ['⏱ سخّنها دقيقة وكُلها', '⏱ Heat 1 minute and eat'], h: ['أكل بيتي مطبوخ… <em>جاهز بدقيقة</em>', 'Home-cooked meals… <em>ready in a minute</em>'],
      s: ['اختار حجمك: ١٠٠ أو ١٥٠ أو ٢٠٠ جم بروتين وكارب', 'Pick your size: 100, 150 or 200 g protein and carbs'], p: true },
    { f: 'mix', k: ['🥗 مكس بمزاجك', '🥗 Mix your way'], h: ['اختار البروتين… <em>والكارب اللي تحبه</em>', 'Pick your protein… <em>and the carb you like</em>'],
      s: ['رز، برغل، بطاطس، بطاطا حلوة، أو بدون كارب. نفس سعر الوجبة ونفس العرض', 'Rice, bulgur, potato, sweet potato, or no carbs. Same price, same offer'] },
    { f: 'sweets', k: ['🍫 حلويات صحية', '🍫 Healthy desserts'], h: ['حلويات <em>بدون سكر مضاف</em>', 'Desserts with <em>no added sugar</em>'],
      s: ['كيكة دبي، سباستيان، كنافة، براوني… حلاوة بدون تأنيب ضمير', 'Dubai cake, Sebastian, kunafa, brownie… sweet without the guilt'] },
    { f: 'sweets', k: ['🥜 سناكات صحية', '🥜 Healthy snacks'], h: ['سناكات صحية <em>لكل وقت</em>', 'Healthy snacks <em>for any time</em>'],
      s: ['جرانولا بالعسل، زبدة فول سوداني، شوكوبار… للدوام والجيم والطريق', 'Honey granola, peanut butter, chocobars… for work, gym and the road'] },
    { f: 'sauces', k: ['🥫 صوصات صحية', '🥫 Healthy sauces'], h: ['صوصات خفيفة <em>وطعمها قوي</em>', 'Light sauces, <em>big flavour</em>'],
      s: ['رانش، بفلو، تي إن تي، معبوج… بسعرات قليلة', 'Ranch, buffalo, TNT, mabooj… low in calories'] },
    { f: 'frozen', k: ['❄️ فروزن', '❄️ Frozen'], h: ['دجاج وروبيان كرسبي <em>من مطبخنا</em>', 'Crispy chicken & shrimp <em>from our kitchen</em>'],
      s: ['خلّه بالفريزر واطبخه وقت ما تبي', 'Keep it in the freezer, cook it whenever you like'] }
  ];
  var css = document.createElement('style');
  css.textContent = '.vb-rot{display:grid;gap:8px;transition:opacity .35s ease,transform .35s ease}.vb-rot.out{opacity:0;transform:translateY(6px)}' +
    '.vb-nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}' +
    '.vb-dots{display:flex;gap:6px}.vb-dots button{width:8px;height:8px;border-radius:50%;background:rgba(244,246,238,.35);padding:0}.vb-dots button[aria-current="true"]{background:#FF7700;width:20px;border-radius:5px}' +
    '.vb-shop{font-size:.8rem;font-weight:700;color:#16190F;background:#F4F6EE;border-radius:999px;padding:5px 12px}' +
    '@media (prefers-reduced-motion:reduce){.vb-rot{transition:none}}';
  document.head.appendChild(css);

  // wrap the rotating part so it fades as one block
  var rot = document.createElement('div'); rot.className = 'vb-rot';
  box.insertBefore(rot, kick); rot.appendChild(kick); rot.appendChild(head);
  if (!sub) { sub = document.createElement('div'); sub.className = 'vb-sub'; }
  rot.appendChild(sub);
  if (para) rot.appendChild(para);
  var nav = document.createElement('div'); nav.className = 'vb-nav';
  nav.innerHTML = '<div class="vb-dots" role="tablist" aria-label="أقسام">' + S.map(function (x, i) { return '<button type="button" data-i="' + i + '" aria-label="' + x.k[0] + '"></button>'; }).join('') + '</div>' +
    '<button type="button" class="vb-shop"><span data-l="ar">تسوّق ←</span><span data-l="en">Shop →</span></button>';
  box.insertBefore(nav, rot.nextSibling);

  var cur = 0, timer = null, paused = false;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function both(a) { return '<span data-l="ar">' + a[0] + '</span><span data-l="en">' + a[1] + '</span>'; }
  function show(i, instant) {
    var x = S[i];
    var paint = function () {
      kick.innerHTML = both(x.k); head.innerHTML = both(x.h); sub.innerHTML = both(x.s);
      if (para) para.style.display = x.p ? '' : 'none';
      nav.querySelectorAll('.vb-dots button').forEach(function (b, j) { b.setAttribute('aria-current', j === i ? 'true' : 'false'); });
      rot.classList.remove('out');
    };
    cur = i;
    if (instant || reduce) { paint(); return; }
    rot.classList.add('out'); setTimeout(paint, 330);
  }
  function next() { if (!paused && !document.hidden) show((cur + 1) % S.length); }
  function start() { clearInterval(timer); if (!reduce) timer = setInterval(next, 4500); }
  show(0, true); start();
  var hero = box.closest('.hero');
  hero.addEventListener('mouseenter', function () { paused = true; });
  hero.addEventListener('mouseleave', function () { paused = false; });
  nav.addEventListener('click', function (e) {
    var d = e.target.closest('.vb-dots button');
    if (d) { show(Number(d.dataset.i)); start(); return; }
    if (e.target.closest('.vb-shop')) {
      var chip = document.querySelector('.chip[data-f="' + S[cur].f + '"]');
      if (chip) chip.click();
      var g = document.querySelector('.filters') || document.getElementById('grid');
      if (g) g.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    }
  });
})();

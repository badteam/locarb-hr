/* LoCarb Products & Vacuum — products page add-on:
   1) "رتّب المنتجات": drag product icons like a phone home screen; the order is saved for the staff page and the shop.
   2) Pulls any queued new meal photos into the products automatically when the page opens. */
(function () {
  if (window.__vxArrange) return; window.__vxArrange = true;
  var ON_ORDERS = /vacuum-orders/.test(location.pathname);
  if (!ON_ORDERS && !/vacuum-products/.test(location.pathname)) return;
  var SB = 'https://kuvccaqlyyskuvwoykbs.supabase.co';
  var sb = window.supabase.createClient(SB, 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_',
    { auth: { persistSession: true, autoRefreshToken: false, storageKey: 'locarb-portal-auth' } });
  var CATN = { chicken: 'دجاج', beef: 'لحم', fish: 'سي فود', sweets: 'حلويات', frozen: 'فروزن', sauces: 'صوصات' };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var strip = function (n) { return String(n || '').replace(/^\s*فاكيوم\s+/, ''); };
  function thumb(p) {
    if (!p) return '';
    if (/^https?:\/\//.test(p)) return p;
    return SB + '/storage/v1/render/image/public/dish-photos/' + p.split('/').map(encodeURIComponent).join('/') + '?width=260&height=260&resize=cover&quality=70';
  }

  var css = document.createElement('style');
  css.textContent =
    '.va-btn{border:1px solid rgba(22,25,15,.15);background:#fff;color:#16190F;border-radius:12px;padding:9px 14px;font:inherit;font-weight:700;cursor:pointer}' +
    '.va-ov{position:fixed;inset:0;z-index:80;background:#16190F;color:#F4F6EE;display:flex;flex-direction:column;font-family:inherit}' +
    '.va-top{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:calc(12px + env(safe-area-inset-top,0px)) 16px 10px;flex-wrap:wrap}' +
    '.va-top h2{margin:0;font-size:1.15rem}.va-top p{margin:2px 0 0;opacity:.7;font-size:.82rem}' +
    '.va-acts{display:flex;gap:8px}.va-acts button{border:0;border-radius:12px;padding:10px 16px;font:inherit;font-weight:700;cursor:pointer}' +
    '.va-save{background:#FF7700;color:#fff}.va-cancel{background:rgba(255,255,255,.12);color:#F4F6EE}.va-save:disabled{opacity:.5}' +
    '.va-scroll{flex:1;overflow:auto;padding:6px 14px calc(24px + env(safe-area-inset-bottom,0px))}' +
    '.va-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:18px 12px;max-width:1100px;margin:0 auto}' +
    '.va-it{display:grid;justify-items:center;gap:6px;text-align:center;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:manipulation;cursor:grab}' +
    '.va-ic{position:relative;width:76px;height:76px;border-radius:20px;overflow:hidden;background:#2A2F22;display:grid;place-items:center;box-shadow:0 6px 16px -8px rgba(0,0,0,.7)}' +
    '.va-ic img{width:100%;height:100%;object-fit:cover;pointer-events:none;-webkit-user-drag:none}' +
    '.va-ic span{font-size:.62rem;opacity:.6;padding:4px}' +
    '.va-n{position:absolute;top:3px;inset-inline-start:3px;background:rgba(0,0,0,.6);color:#fff;font-size:.6rem;font-weight:700;border-radius:999px;padding:0 6px;line-height:1.5}' +
    '.va-nm{font-size:.74rem;line-height:1.25;max-width:96px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}' +
    '.va-ct{font-size:.62rem;opacity:.55}.va-it.off{opacity:.45}' +
    '.va-ov.drag .va-it:not(.va-chosen) .va-ic{animation:vaw .28s ease-in-out infinite alternate}' +
    '.va-ov.drag .va-it:nth-child(2n) .va-ic{animation-delay:-.14s}' +
    '@keyframes vaw{from{transform:rotate(-2deg)}to{transform:rotate(2deg)}}' +
    '.va-ghost{opacity:.25}.va-chosen .va-ic{transform:scale(1.12);box-shadow:0 0 0 3px #FF7700,0 12px 26px -8px rgba(0,0,0,.8)}' +
    '.va-msg{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#16190F;color:#F4F6EE;padding:10px 18px;border-radius:12px;font-weight:600;z-index:90;max-width:90vw;text-align:center}' +
    '.va-msg.bad{background:#B3261E}' +
    '@media (prefers-reduced-motion: reduce){.va-ov.drag .va-it .va-ic{animation:none}}';
  document.head.appendChild(css);

  function msg(t, bad, keep) {
    var m = document.querySelector('.va-msg'); if (!m) { m = document.createElement('div'); m.className = 'va-msg'; m.setAttribute('role', 'status'); document.body.appendChild(m); }
    m.textContent = t; m.className = 'va-msg' + (bad ? ' bad' : ''); m.hidden = false;
    clearTimeout(msg.t); if (!keep) msg.t = setTimeout(function () { m.hidden = true; }, 3500);
  }

  /* ---------- settings (orders page): quantity discount, owner only ---------- */
  var QD = null;
  function qdPct(n, c) { if (!c.on || n < c.start) return 0; return Math.min(c.max_pct, c.max_pct * (n - c.start + 1) / (c.full - c.start + 1)); }
  function qdRows(c) {
    return [1, 2, 3, 5, 10, c.full].filter(function (n, i, a) { return a.indexOf(n) === i; }).sort(function (a, b) { return a - b; }).map(function (n) {
      var p = qdPct(n, c), unit = Math.round(1000 * (1 - p / 100)) / 1000, tot = Math.floor(n * unit * 200) / 200;
      return '<tr><td class="num">' + n + '</td><td class="num">' + p.toFixed(1) + '%</td><td class="num">' + unit.toFixed(3) + '</td><td class="num">' + tot.toFixed(3) + '</td></tr>';
    }).join('');
  }
  function qdRead() {
    var g = function (id) { return document.getElementById(id); };
    return { on: g('qdOn').checked, start: Number(g('qdStart').value), full: Number(g('qdFull').value), max_pct: Number(g('qdMax').value), min_margin: Number(g('qdMargin').value) };
  }
  function qdHtml(c) {
    var num = function (id, v, min, max, step) { return '<input type="number" id="' + id + '" value="' + v + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" style="width:76px">'; };
    return '<legend>٪ خصم الكمية</legend>' +
      '<label class="row"><input type="checkbox" id="qdOn"' + (c.on ? ' checked' : '') + '> شغّال: كل ما الزبون يزيد وجبات في نفس الطلب، يكبر الخصم</label>' +
      '<label class="row">يبدأ الخصم من ' + num('qdStart', c.start, 2, 50) + ' وجبات</label>' +
      '<label class="row">يوصل لأعلى خصم عند ' + num('qdFull', c.full, 2, 60) + ' وجبة</label>' +
      '<label class="row">أعلى خصم ' + num('qdMax', c.max_pct, 0, 40, 0.1) + ' %</label>' +
      '<label class="row">أقل ربح لازم يبقى في كل وجبة ' + num('qdMargin', c.min_margin, 20, 90) + ' % (الوجبة اللي تكلفتها عالية ياخذ خصم أقل أو ما ياخذ)</label>' +
      '<p class="hint">مثال على وجبة سعرها دينار:</p>' +
      '<table style="width:100%;border-collapse:collapse;font-size:.85rem"><thead><tr><th>عدد الوجبات</th><th>الخصم</th><th>سعر الوجبة</th><th>الإجمالي</th></tr></thead><tbody id="qdTbl">' + qdRows(c) + '</tbody></table>' +
      '<p class="hint">الخصم على الوجبات بس (مو الحلويات والصوصات والفروزن). الإجمالي يتقرّب لتحت لأقرب ٥ فلس.</p>' +
      '<div style="display:flex;gap:8px;align-items:center"><button type="button" class="btn" id="qdSave">حفظ خصم الكمية</button><span id="qdMsg" class="hint"></span></div>';
  }
  async function placeDiscount() {
    var legends = [].filter.call(document.querySelectorAll('fieldset > legend'), function (l) { return /مواعيد التوصيل/.test(l.textContent); });
    if (!legends.length || document.getElementById('qdBox')) return;
    if (!QD) {
      if (placeDiscount.loading || placeDiscount.denied) return; placeDiscount.loading = true;
      var r = await sb.rpc('vacuum_get_qty_discount'); placeDiscount.loading = false;
      if (r.error || !r.data) { placeDiscount.denied = true; return; } QD = r.data;
      if (document.getElementById('qdBox')) return;
      legends = [].filter.call(document.querySelectorAll('fieldset > legend'), function (l) { return /مواعيد التوصيل/.test(l.textContent); });
      if (!legends.length) return;
    }
    var fs = document.createElement('fieldset'); fs.id = 'qdBox'; fs.innerHTML = qdHtml(QD);
    legends[0].parentNode.parentNode.insertBefore(fs, legends[0].parentNode.nextSibling);
    fs.addEventListener('input', function () { var c = qdRead(); if (c.full >= c.start) document.getElementById('qdTbl').innerHTML = qdRows(c); });
    document.getElementById('qdSave').onclick = async function () {
      var b = this, m = document.getElementById('qdMsg'), c = qdRead();
      if (!(c.start >= 2 && c.full >= c.start && c.max_pct >= 0 && c.max_pct <= 40 && c.min_margin >= 20 && c.min_margin <= 90)) { m.textContent = 'في رقم مو مضبوط: لازم "يوصل لأعلى خصم" أكبر من أو يساوي "يبدأ من"، وأعلى خصم بين 0 و40، وأقل ربح بين 20 و90.'; return; }
      b.disabled = true; m.textContent = 'جاري الحفظ…';
      var r = await sb.rpc('vacuum_set_qty_discount', { p: c }); b.disabled = false;
      if (r.error) { m.textContent = 'ما انحفظ: ' + ((r.error.message || '').indexOf('owner') >= 0 ? 'التعديل للمالك بس' : r.error.message); return; }
      QD = r.data; m.textContent = '✓ انحفظ، وطلع في صفحة البيع على طول';
    };
  }
  /* ---------- settings (orders page): cart rewards — delivery fee, free delivery, gift tiers, snacks discount; owner only ---------- */
  var RW = null, RWP = [];
  function rwTierHtml(t, i) {
    return '<div class="rwt" data-i="' + i + '" style="border:1px solid rgba(0,0,0,.12);border-radius:12px;padding:8px 10px;margin:6px 0;display:grid;gap:6px">' +
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">🎁 من <input type="number" class="rwAt" min="1" max="500" step="0.5" value="' + esc(t.at) + '" style="width:80px"> د.ك ياخذ هدية:' +
      '<button type="button" class="pill rwDel" style="margin-inline-start:auto">شيل المرحلة</button></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:6px 14px">' + RWP.map(function (p) {
        return '<label style="display:flex;gap:4px;align-items:center;font-size:.85rem"><input type="checkbox" class="rwG" value="' + esc(p.id) + '"' + ((t.gifts || []).indexOf(p.id) >= 0 ? ' checked' : '') + '>' + esc(p.name) + ' <small style="opacity:.6">(' + Number(p.price).toFixed(3) + ')</small></label>';
      }).join('') + '</div></div>';
  }
  function rwHtml(r) {
    var num = function (id, v, min, max, step) { return '<input type="number" id="' + id + '" value="' + v + '" min="' + min + '" max="' + max + '" step="' + (step || 1) + '" style="width:80px">'; };
    return '<legend>🎯 جوايز السلة</legend>' +
      '<label class="row"><input type="checkbox" id="rwOn"' + (r.on ? ' checked' : '') + '> شغّال: بار في السلة يتعبى كل ما الزبون يزيد طلبه، ويفتح جوايز</label>' +
      '<label class="row">🧾 أقل طلب من الموقع ' + num('rwMin', r.min_order != null ? r.min_order : 0, 0, 100, 0.5) + ' د.ك (صفر = بدون حد أدنى)</label>' +
      '<label class="row">رسوم التوصيل للطلب الصغير ' + num('rwFee', r.delivery_fee, 0, 5, 0.25) + ' د.ك</label>' +
      '<label class="row">🚚 التوصيل مجاني من ' + num('rwFree', r.free_delivery_at, 0, 500, 0.5) + ' د.ك</label>' +
      '<div id="rwTiers">' + (r.tiers || []).map(rwTierHtml).join('') + '</div>' +
      '<div><button type="button" class="pill" id="rwAdd">＋ مرحلة هدية</button></div>' +
      '<label class="row">نهاية البار عند ' + num('rwEnd', r.bar_end || 40, 1, 500, 1) + ' د.ك</label>' +
      '<label class="row"><input type="checkbox" id="rwUpOn"' + (r.upsell_on ? ' checked' : '') + '> 🍫 الحلويات والسناكات تطلع للزبون في السلة بخصم ' + num('rwUp', r.upsell_pct, 0, 30, 1) + ' % (بس لو طلبه فيه وجبة)</label>' +
      '<p class="hint">المبلغ يتحسب بعد خصم الكمية ومن غير التوصيل. الهدية لازم يكون في الطلب وجبة وحدة على الأقل، وياخذ هدايا أعلى مرحلة وصلها بس.</p>' +
      '<div style="display:flex;gap:8px;align-items:center"><button type="button" class="btn" id="rwSave">حفظ جوايز السلة</button><span id="rwMsg" class="hint"></span></div>';
  }
  function rwRead() {
    var g = function (id) { return document.getElementById(id); };
    return { on: g('rwOn').checked, min_order: Number(g('rwMin').value), delivery_fee: Number(g('rwFee').value), free_delivery_at: Number(g('rwFree').value), bar_end: Number(g('rwEnd').value),
      upsell_on: g('rwUpOn').checked, upsell_pct: Number(g('rwUp').value),
      tiers: [].map.call(document.querySelectorAll('#rwTiers .rwt'), function (b) {
        return { at: Number(b.querySelector('.rwAt').value), gifts: [].filter.call(b.querySelectorAll('.rwG'), function (x) { return x.checked; }).map(function (x) { return x.value; }) };
      }) };
  }
  async function placeRewards() {
    var box = document.getElementById('qdBox');
    if (!box || document.getElementById('rwBox')) return;
    if (!RW) {
      if (placeRewards.loading || placeRewards.denied) return; placeRewards.loading = true;
      var r = await sb.rpc('vacuum_get_rewards'); placeRewards.loading = false;
      if (r.error || !r.data) { placeRewards.denied = true; return; }
      RW = r.data.rewards; RWP = r.data.products || [];
      box = document.getElementById('qdBox'); if (!box || document.getElementById('rwBox')) return;
    }
    var fs = document.createElement('fieldset'); fs.id = 'rwBox'; fs.innerHTML = rwHtml(RW);
    box.parentNode.insertBefore(fs, box.nextSibling);
    fs.addEventListener('click', function (e) {
      if (e.target.id === 'rwAdd') { var c = rwRead(); var last = c.tiers[c.tiers.length - 1]; c.tiers.push({ at: last ? last.at + 10 : Math.max(c.free_delivery_at + 15, 25), gifts: [] }); RW = Object.assign(RW, c); document.getElementById('rwTiers').innerHTML = RW.tiers.map(rwTierHtml).join(''); }
      if (e.target.classList.contains('rwDel')) { e.target.closest('.rwt').remove(); }
    });
    document.getElementById('rwSave').onclick = async function () {
      var b = this, m = document.getElementById('rwMsg'), c = rwRead();
      var bad = c.tiers.some(function (t, i) { return !(t.at > 0) || !t.gifts.length || (i && t.at <= c.tiers[i - 1].at); });
      if (bad || !(c.delivery_fee >= 0 && c.delivery_fee <= 5) || !(c.min_order >= 0 && c.min_order <= 100) || !(c.upsell_pct >= 0 && c.upsell_pct <= 30)) { m.textContent = 'راجع الأرقام: كل مرحلة لازم مبلغها أكبر من اللي قبلها وفيها هدية وحدة على الأقل، والتوصيل لين ٥ دنانير، وأقل طلب لين ١٠٠ دينار، وخصم الحلويات لين 30٪.'; return; }
      b.disabled = true; m.textContent = 'جاري الحفظ…';
      var r = await sb.rpc('vacuum_set_rewards', { p: c }); b.disabled = false;
      if (r.error) { m.textContent = 'ما انحفظ: ' + ((r.error.message || '').indexOf('owner') >= 0 ? 'التعديل للمالك بس' : r.error.message); return; }
      RW = r.data.rewards; m.textContent = '✓ انحفظ، وطلع في صفحة البيع على طول';
    };
  }
  if (ON_ORDERS) { new MutationObserver(function () { placeDiscount(); placeRewards(); }).observe(document.body, { childList: true, subtree: true }); return; }

  // the arrange button sits next to "＋ منتج جديد" (the page redraws that bar, so keep putting it back)
  function placeButton() {
    var add = document.getElementById('add');
    if (!add || document.getElementById('vaOpen')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.id = 'vaOpen'; b.className = 'va-btn'; b.textContent = '↕ رتّب المنتجات';
    b.onclick = openArrange;
    add.parentNode.insertBefore(b, add);
  }
  new MutationObserver(placeButton).observe(document.body, { childList: true, subtree: true });

  var sortLib = null;
  function loadSortable() {
    if (window.Sortable) return Promise.resolve();
    if (sortLib) return sortLib;
    sortLib = new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js';
      s.onload = ok; s.onerror = function () { sortLib = null; bad(new Error('lib')); }; document.head.appendChild(s);
    });
    return sortLib;
  }

  async function openArrange() {
    var btn = document.getElementById('vaOpen'); if (btn) { btn.disabled = true; btn.textContent = 'لحظة…'; }
    try {
      var r = await Promise.all([sb.rpc('vacuum_products_list'), loadSortable()]);
      if (r[0].error) throw new Error(r[0].error.message);
      var map = {}, items = [];
      (r[0].data || []).forEach(function (x) {
        if (!map[x.name_ar]) { map[x.name_ar] = { name: x.name_ar, cat: x.cat, img: x.image_path, active: false }; items.push(map[x.name_ar]); }
        var g = map[x.name_ar]; if (!g.img && x.image_path) g.img = x.image_path; if (x.active) g.active = true;
      });
      showOverlay(items);
    } catch (e) {
      msg(e.message === 'lib' ? 'ما قدرنا نفتح الترتيب، تأكد من النت وجرّب مرة ثانية.' : 'صار خطأ: ' + e.message, true);
    } finally { if (btn) { btn.disabled = false; btn.textContent = '↕ رتّب المنتجات'; } }
  }

  function showOverlay(items) {
    var ov = document.createElement('div');
    ov.className = 'va-ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', 'ترتيب المنتجات');
    ov.innerHTML = '<div class="va-top"><div><h2>رتّب المنتجات</h2><p>اضغط مطوّل على أي منتج واسحبه لمكانه. نفس الترتيب يطلع في صفحة البيع.</p></div>' +
      '<div class="va-acts"><button type="button" class="va-cancel">إلغاء</button><button type="button" class="va-save">حفظ الترتيب</button></div></div>' +
      '<div class="va-scroll"><div class="va-grid">' + items.map(function (g, i) {
        var u = thumb(g.img);
        return '<div class="va-it' + (g.active ? '' : ' off') + '" data-name="' + esc(g.name) + '">' +
          '<div class="va-ic">' + (u ? '<img src="' + esc(u) + '" alt="" loading="lazy" draggable="false">' : '<span>بدون صورة</span>') + '<b class="va-n">' + (i + 1) + '</b></div>' +
          '<div class="va-nm">' + esc(strip(g.name)) + '</div><div class="va-ct">' + esc(CATN[g.cat] || g.cat) + (g.active ? '' : ' · مخفي') + '</div></div>';
      }).join('') + '</div></div>';
    document.body.appendChild(ov);
    document.documentElement.style.overflow = 'hidden';
    var grid = ov.querySelector('.va-grid'), changed = false;
    function renumber() { grid.querySelectorAll('.va-n').forEach(function (n, i) { n.textContent = i + 1; }); }
    var so = window.Sortable.create(grid, {
      animation: 200, delay: 220, delayOnTouchOnly: true, touchStartThreshold: 6, forceFallback: true, fallbackTolerance: 4,
      ghostClass: 'va-ghost', chosenClass: 'va-chosen', scroll: true, scrollSensitivity: 90, scrollSpeed: 14, bubbleScroll: true,
      onStart: function () { ov.classList.add('drag'); if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {} },
      onEnd: function (ev) { ov.classList.remove('drag'); if (ev.oldIndex !== ev.newIndex) { changed = true; renumber(); } }
    });
    function close() { so.destroy(); ov.remove(); document.documentElement.style.overflow = ''; }
    ov.querySelector('.va-cancel').onclick = function () { if (changed && !confirmLeave()) return; close(); };
    function confirmLeave() { var c = ov.querySelector('.va-cancel'); if (c.dataset.sure) return true; c.dataset.sure = 1; c.textContent = 'أكيد؟ الترتيب ما راح ينحفظ'; return false; }
    ov.querySelector('.va-save').onclick = async function () {
      var b = this; b.disabled = true; b.textContent = 'جاري الحفظ…';
      var order = [].map.call(grid.querySelectorAll('.va-it'), function (x) { return x.dataset.name; });
      var r = await sb.rpc('vacuum_products_reorder', { p: order });
      if (r.error) { b.disabled = false; b.textContent = 'حفظ الترتيب'; msg('ما انحفظ: ' + ((r.error.message || '').indexOf('not allowed') >= 0 ? 'ما عندك صلاحية' : r.error.message), true); return; }
      msg('انحفظ الترتيب، وطلع في صفحة البيع', false, true);
      setTimeout(function () { location.reload(); }, 700);
    };
  }

  // queued photos from Google Drive: pull them one by one, then refresh the list
  (async function pullPhotos() {
    try {
      var s = (await sb.auth.getSession()).data.session; if (!s) return;
      var p = await sb.rpc('vacuum_photo_pending'); var left = p.data || 0;
      if (p.error || !left) return;
      var total = left, got = 0, failed = 0;
      for (var i = 0; i < total + 2; i++) {
        msg('جاري تنزيل الصور الجديدة… ' + (got + failed) + ' من ' + total, false, true);
        var r = await sb.functions.invoke('vacuum-photo-import', { body: {} });
        if (r.error) { msg('تنزيل الصور وقف: ' + r.error.message, true); return; }
        if (r.data && r.data.done) break;
        if (r.data && r.data.ok) got++; else failed++;
      }
      msg('نزلت ' + got + ' صورة' + (failed ? '، و' + failed + ' ما نزلت' : '') + '. جاري التحديث…', !!failed, true);
      setTimeout(function () { location.reload(); }, 1500);
    } catch (e) {}
  })();
})();

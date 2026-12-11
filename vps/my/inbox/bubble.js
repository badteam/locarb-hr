/* LoCarb "المحادثات" — bubbles v1 (Badr approved 15/11/2026). Loaded after index.html's app, attach.js, ux.js and speed.js.
 *  1) iPhone sideways-shift fix: a long unbroken text (a Tap payment link is hundreds of characters) made the bubble, then the whole page,
 *     wider than the screen. Bubbles now break anywhere, links are shown short ("🔗 رابط الدفع" / "🔗 domain/…", the full link still opens
 *     and copies), and the page / panes can never be wider than the screen (tool rows scroll inside their own row only).
 *  2) Tap / long-press / right-click a bubble → 📋 نسخ (full text, full links) · ✏️ تعديل (our own text: back into the box, never sent by itself;
 *     WhatsApp has no edit or delete for a sent message) · ↩️ رد (a short quote line on top of the box). Taps on photos, links, voice notes,
 *     videos and buttons keep working as before.
 *  3) 👨 | 👩 per chat: the ready replies (⚡ / "/" list and 📋 ردود جاهزة) use the female wording (body_f) and the greeting chips switch to
 *     feminine Kuwaiti forms when 👩 is on; ✨ suggest and 🎭 rewrite get the gender too. Default = customers.gender, else 👨; the staff's
 *     choice is saved per chat (inbox-mute gender_get / gender_set, table inbox_chat_gender) and wins.
 *     How: the app's own code is untouched — the ready-reply list from qr_list is switched in place (same objects the app keeps), and the
 *     gender is added to the suggest / rewrite requests on their way out.
 */
(function () {
  'use strict';
  if (window.LCXBUB) return;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var FN = 'https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/';
  var MUTE = FN + 'inbox-mute';
  var cur = function () { try { return window.LCX && LCX.cur ? LCX.cur() : null; } catch (e) { return null; } };
  var toast = function (t) { try { if (window.LCX && LCX.toast) return LCX.toast(t); } catch (e) {} };

  /* ---------- 1) no sideways page ---------- */
  var CSS = ''
    + 'html,body{overflow-x:hidden;max-width:100vw}'
    + '#s-app,#s-app>.pane,#chat-pane,#chat-bar,#c-cust,#msgs,#composer,#composer .row,.lcx-tools,.lcx-tabs,#chips,#lcx-sum,#lcx-search,#list-pane,#list{min-width:0;max-width:100%;box-sizing:border-box}'
    + '#s-app{width:100%;max-width:100vw;overflow-x:hidden}'
    + '#msgs{overflow-x:hidden}'
    + '#msgs .m{min-width:0;max-width:85%;overflow-wrap:anywhere;word-break:break-word}'
    + '#msgs .m a{overflow-wrap:anywhere;word-break:break-all}'
    + '#msgs .m img,#msgs .m video,#msgs .m audio{max-width:100%}'
    + '#msgs .m .ai{overflow-wrap:anywhere}'
    + '#msgs .m a.lcx-url{color:inherit;text-decoration:underline;text-underline-offset:2px;font-weight:600;word-break:normal;overflow-wrap:anywhere}'
    + '#c-cust{overflow-x:auto;scrollbar-width:none}#c-cust::-webkit-scrollbar{display:none}'
    + '#chips{overflow-x:auto}'
    + '#composer textarea{min-width:0;overflow-wrap:anywhere}'
    + '#msgs .m.lcx-sel{outline:2px solid var(--orange,#f80);outline-offset:1px}'
    + '#bub-menu{position:fixed;z-index:160;min-width:170px;max-width:calc(100vw - 16px);background:var(--ink-2,#222);border:1px solid var(--line,#444);border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.4);padding:6px;display:none}'
    + '#bub-menu.on{display:block}'
    + '#bub-menu button{display:flex;gap:10px;align-items:center;width:100%;text-align:start;padding:11px 12px;border-radius:10px;font-size:15px;color:var(--fg,#fff);background:none;border:0}'
    + '#bub-menu button:active,#bub-menu button:focus-visible{background:var(--ink-3,#333)}'
    + '#bub-g{display:inline-flex;flex:none;border:1px solid var(--line,#444);border-radius:999px;overflow:hidden;height:30px}'
    + '#bub-g button{padding:0 8px;font-size:15px;line-height:28px;background:none;border:0;opacity:.45;filter:grayscale(1)}'
    + '#bub-g button[aria-pressed="true"]{opacity:1;filter:none;background:var(--ink-3,#333)}'
    + '@media (hover:none){#msgs .m{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}}'   // phones: long-press = our menu (📋 نسخ) instead of the iOS text loupe
    + '@media (max-width:640px){#bub-g button{padding:0 6px}}';

  /* ---------- links: short, tappable, full link kept ---------- */
  var URL_RE = /\bhttps?:\/\/[^\s<>"'«»]+[^\s<>"'«».,،؛:;!?)\]}]/gi;
  function label(u) {
    var host = ''; try { host = new URL(u).hostname.replace(/^www\./, ''); } catch (e) { host = u.replace(/^https?:\/\//, '').split(/[\/?#]/)[0]; }
    if (/(^|\.)tap\.company$/i.test(host) || /(^|\.)checkout\.tap/i.test(host)) return '🔗 رابط الدفع';
    if (u.length <= 45) return u;
    return '🔗 ' + host + '/…';
  }
  function linkify(m) {
    if (m.dataset.lx) return; m.dataset.lx = '1';
    var nodes = [];
    for (var i = 0; i < m.childNodes.length; i++) { var n = m.childNodes[i]; if (n.nodeType === 3 && /https?:\/\//i.test(n.nodeValue)) nodes.push(n); }
    nodes.forEach(function (n) {
      var s = n.nodeValue, frag = document.createDocumentFragment(), last = 0; URL_RE.lastIndex = 0; var x;
      while ((x = URL_RE.exec(s))) {
        if (x.index > last) frag.appendChild(document.createTextNode(s.slice(last, x.index)));
        var a = document.createElement('a'); a.className = 'lcx-url'; a.href = x[0]; a.target = '_blank'; a.rel = 'noopener';
        a.dataset.url = x[0]; var lb = label(x[0]); a.textContent = lb; a.title = x[0]; if (!/[\u0600-\u06FF]/.test(lb)) a.dir = 'ltr';
        frag.appendChild(a); last = x.index + x[0].length;
      }
      if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
      n.parentNode.replaceChild(frag, n);
    });
  }
  function scan() { var b = $('#msgs'); if (!b) return; var ms = b.querySelectorAll('.m:not([data-lx])'); for (var i = 0; i < ms.length; i++) linkify(ms[i]); }

  /* the bubble's own text: its text nodes + full links (no time line, no voice/photo transcript, no media) */
  function textOf(m) {
    var out = '';
    for (var i = 0; i < m.childNodes.length; i++) {
      var n = m.childNodes[i];
      if (n.nodeType === 3) out += n.nodeValue;
      else if (n.nodeType === 1 && n.classList.contains('lcx-url')) out += n.dataset.url;
      else if (n.nodeType === 1 && n.tagName === 'BR') out += '\n';
    }
    return out.trim();
  }

  /* ---------- 2) the bubble menu ---------- */
  var menu, selB = null, pressT = null, pressXY = null, longDone = false;
  function closeMenu() { if (menu) menu.classList.remove('on'); if (selB) selB.classList.remove('lcx-sel'); selB = null; }
  function openMenu(m, x, y) {
    var txt = textOf(m); var own = m.classList.contains('agent') || m.classList.contains('team');
    var note = m.classList.contains('lcx-note');
    var items = [];
    if (txt) items.push('<button type="button" role="menuitem" data-a="copy">📋 نسخ</button>');
    if (txt && own && !note) items.push('<button type="button" role="menuitem" data-a="edit">✏️ تعديل</button>');
    if (txt && !note) items.push('<button type="button" role="menuitem" data-a="reply">↩️ رد</button>');
    if (!items.length) return false;
    closeMenu(); selB = m; m.classList.add('lcx-sel');
    menu.innerHTML = items.join(''); menu.classList.add('on');
    var w = menu.offsetWidth, h = menu.offsetHeight, vw = document.documentElement.clientWidth, vh = window.innerHeight;
    menu.style.left = Math.max(8, Math.min(x - w / 2, vw - w - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(y + 8, vh - h - 8)) + 'px';
    var f = $('button', menu); if (f) try { f.focus({ preventScroll: true }); } catch (e) {}
    return true;
  }
  function copyText(t) {
    // the old way first: it works inside the tap on iPhone and never waits; then the clipboard API (it can wait for window focus)
    if (legacyCopy(t)) return toast('اتنسخ');
    if (!navigator.clipboard || !window.isSecureContext) return toast('ما قدرت أنسخ');
    var to = setTimeout(function () { to = null; toast('ما قدرت أنسخ'); }, 3000);
    navigator.clipboard.writeText(t).then(function () { if (to) { clearTimeout(to); toast('اتنسخ'); } }, function () { if (to) { clearTimeout(to); toast('ما قدرت أنسخ'); } });
  }
  function legacyCopy(t) {
    var ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length); var ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove(); return ok;
  }
  function toBox(v) {
    var t = $('#text'); if (!t) return; t.value = v; t.dispatchEvent(new Event('input', { bubbles: true }));
    try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); } t.selectionStart = t.selectionEnd = t.value.length;
  }
  function act(a, m) {
    var txt = textOf(m); if (!txt) return;
    if (a === 'copy') copyText(txt);
    else if (a === 'edit') { toBox(txt); toast('واتساب ما يسمح بتعديل الرسالة عند العميل — عدّلها وأرسلها من جديد'); }
    else if (a === 'reply') {
      var one = txt.replace(/\s+/g, ' ').trim(); var q = '↩️ «' + (one.length > 40 ? one.slice(0, 40) + '…' : one) + '»';
      var t2 = $('#text'); var rest = t2 ? t2.value.replace(/^↩️ «[^\n]*»\n?/, '') : ''; toBox(q + '\n' + rest);
    }
  }
  var SKIP = 'a,img,audio,video,button,input,textarea,select,label,summary,details,.lcx-url,[role="button"],.lcx-media,.lcx-audio,.lcx-vid';

  function bindMenu() {
    menu = document.createElement('div'); menu.id = 'bub-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'خيارات الرسالة');
    document.body.appendChild(menu);
    menu.addEventListener('click', function (e) { var b = e.target.closest('button[data-a]'); if (!b || !selB) return; var m = selB; closeMenu(); act(b.dataset.a, m); });
    var box = $('#msgs');
    var bubbleAt = function (e) { var m = e.target.closest && e.target.closest('#msgs .m'); if (!m || (e.target.closest(SKIP) && e.target.closest(SKIP) !== m)) return null; return m; };
    box.addEventListener('contextmenu', function (e) { var m = bubbleAt(e); if (!m) return; if (openMenu(m, e.clientX, e.clientY)) e.preventDefault(); });
    box.addEventListener('click', function (e) {
      if (longDone) { longDone = false; e.preventDefault(); return; }
      var m = bubbleAt(e); if (!m) return;
      var sel = window.getSelection && String(window.getSelection()); if (sel && sel.trim()) return;   // selecting text by hand
      if (selB === m && menu.classList.contains('on')) { closeMenu(); return; }
      openMenu(m, e.clientX, e.clientY);
    });
    box.addEventListener('touchstart', function (e) {
      longDone = false; var m = bubbleAt(e); if (!m || e.touches.length !== 1) return; var t = e.touches[0]; pressXY = [t.clientX, t.clientY];
      clearTimeout(pressT); pressT = setTimeout(function () { pressT = null; if (openMenu(m, pressXY[0], pressXY[1])) { longDone = true; if (navigator.vibrate) try { navigator.vibrate(10); } catch (er) {} } }, 480);
    }, { passive: true });
    var cancel = function () { clearTimeout(pressT); pressT = null; };
    box.addEventListener('touchmove', function (e) { if (!pressXY || !pressT) return; var t = e.touches[0]; if (Math.abs(t.clientX - pressXY[0]) > 10 || Math.abs(t.clientY - pressXY[1]) > 10) cancel(); }, { passive: true });
    box.addEventListener('touchend', cancel, { passive: true });
    box.addEventListener('touchcancel', cancel, { passive: true });
    box.addEventListener('scroll', closeMenu, { passive: true });
    document.addEventListener('click', function (e) { if (menu.classList.contains('on') && !e.target.closest('#bub-menu') && !e.target.closest('#msgs .m')) closeMenu(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
    window.addEventListener('resize', closeMenu);
  }

  /* ---------- 3) 👨 | 👩 ---------- */
  var G = {}, LISTS = [];   // G[chat key] = 'm' | 'f'
  function gNow() { var c = cur(); return c && G[c.key] === 'f' ? 'f' : 'm'; }
  function applyReplies() {
    var f = gNow() === 'f';
    LISTS.forEach(function (l) { l.forEach(function (r) { if (r && r.__m !== undefined) r.body = f && r.body_f ? r.body_f : r.__m; }); });
  }
  // the greeting chips (index.html drawChips): male text → Kuwaiti feminine
  var FEM = [
    [/أستاذ(?!ة)(\s)/g, 'أستاذة$1'], [/أستاذي/g, 'أستاذتي'], [/أساعدك/g, 'أساعدج'], [/نخدمك/g, 'نخدمج'], [/عليك/g, 'عليج'], [/يعطيك/g, 'يعطيج'],
    [/حياك/g, 'حياج'], [/تفضل(?!ي)/g, 'تفضلي'], [/أخوي/g, 'أختي'], [/نورتنا/g, 'نورتينا'], [/تحتاجه؟/g, 'تحتاجينه؟'], [/تحتاج؟/g, 'تحتاجين؟']
  ];
  function chipFix() {
    var el = $('#chips'); if (!el) return; var f = gNow() === 'f';
    Array.prototype.forEach.call(el.querySelectorAll('button'), function (b) {
      if (b.dataset.m === undefined || (b.dataset.m !== b.textContent && b.dataset.f !== b.textContent)) { b.dataset.m = b.textContent; var t = b.textContent; FEM.forEach(function (p) { t = t.replace(p[0], p[1]); }); b.dataset.f = t; }
      var want = f ? b.dataset.f : b.dataset.m; if (b.textContent !== want) b.textContent = want;
    });
  }
  function drawToggle() {
    var g = $('#bub-g'); if (!g) return; var v = gNow();
    g.querySelector('[data-g="m"]').setAttribute('aria-pressed', String(v === 'm'));
    g.querySelector('[data-g="f"]').setAttribute('aria-pressed', String(v === 'f'));
  }
  function refreshAll() {
    applyReplies(); chipFix(); drawToggle();
    var q = $('#qr-q'); if (q && $('#qr-sheet') && !$('#qr-sheet').hidden) q.dispatchEvent(new Event('input', { bubbles: true }));   // redraw the 📋 sheet
    var t = $('#text'); var sl = $('#lcx-slash'); if (t && sl && sl.classList.contains('on') && t.value.charAt(0) === '/') t.dispatchEvent(new Event('input', { bubbles: true }));   // redraw the ⚡ list
  }
  async function loadGender(c) {
    if (!c || G[c.key]) return;
    G[c.key] = 'm';
    try {
      var j = await LCX.api({ action: 'gender_get', jid: c.jid }, MUTE, true);
      if (j && (j.gender === 'm' || j.gender === 'f') && !G['_set_' + c.key]) G[c.key] = j.gender;
    } catch (e) {}
    var k = cur(); if (k && k.key === c.key) refreshAll();
  }
  async function setGender(v) {
    var c = cur(); if (!c || (v !== 'm' && v !== 'f')) return;
    var old = G[c.key]; G[c.key] = v; G['_set_' + c.key] = true; refreshAll();
    var j = null; try { j = await LCX.api({ action: 'gender_set', jid: c.jid, gender: v }, MUTE, true); } catch (e) {}
    if (!j || !j.ok) { G[c.key] = old || 'm'; refreshAll(); toast('ما قدرت أحفظ 👨/👩، جرّب مرة ثانية'); return; }
    toast(v === 'f' ? '👩 الردود الجاهزة بصيغة المؤنث' : '👨 الردود الجاهزة بصيغة المذكر');
  }
  function buildToggle() {
    var tools = $('.lcx-tools'); var z = $('#lcx-slash-btn'); if (!tools || !z || $('#bub-g')) return;
    var g = document.createElement('span'); g.id = 'bub-g'; g.setAttribute('role', 'group'); g.setAttribute('aria-label', 'صيغة الردود: رجل أو امرأة');
    g.innerHTML = '<button type="button" data-g="m" aria-label="رجل" title="العميل رجل">👨</button><button type="button" data-g="f" aria-label="امرأة" title="العميلة امرأة">👩</button>';
    z.insertAdjacentElement('afterend', g);
    g.addEventListener('click', function (e) { var b = e.target.closest('button[data-g]'); if (!b) return; e.preventDefault(); setGender(b.dataset.g); });
    drawToggle();
  }

  /* requests on their way out / answers on their way in (the app's own fetch calls) */
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf(FN) !== 0 || !init || typeof init.body !== 'string') return realFetch(input, init);
    var body; try { body = JSON.parse(init.body); } catch (e) { return realFetch(input, init); }
    var a = body && body.action;
    if ((a === 'suggest' || a === 'rewrite') && !body.gender) {
      body.gender = gNow(); init = Object.assign({}, init, { body: JSON.stringify(body) });
      return realFetch(input, init);
    }
    if (a === 'qr_list') {
      return realFetch(input, init).then(function (r) {
        if (!r.ok) return r;
        return r.clone().json().then(function (j) {
          if (!j || !Array.isArray(j.replies)) return r;
          j.replies.forEach(function (x) { if (x && x.__m === undefined) x.__m = x.body; });
          LISTS.push(j.replies); if (LISTS.length > 6) LISTS.shift();   // the app keeps these same arrays (index QR, ux.js S.qr)
          applyReplies();
          return wrapJson(j, r);
        }, function () { return r; });
      });
    }
    return realFetch(input, init);
  };
  // hand the app our parsed objects (not a fresh copy), so in-place switching reaches its cached list
  function wrapJson(j, r) {
    var res = new Response(JSON.stringify(j), { status: r.status, statusText: r.statusText, headers: r.headers });
    res.json = function () { return Promise.resolve(j); };
    return res;
  }

  /* ---------- start ---------- */
  function build() {
    if (!$('#msgs') || !$('#composer') || !window.LCX || !$('.lcx-tools') || !$('#lcx-slash-btn')) return false;
    var st = document.createElement('style'); st.id = 'bub-css'; st.textContent = CSS; document.head.appendChild(st);
    bindMenu(); buildToggle();
    new MutationObserver(function () { scan(); }).observe($('#msgs'), { childList: true, subtree: true });
    scan();
    var chips = $('#chips'); if (chips) new MutationObserver(function () { chipFix(); }).observe(chips, { childList: true, subtree: true, characterData: true });
    var last = null;
    setInterval(function () {
      var c = cur(); var k = c ? c.key : null; if (k === last) return; last = k; closeMenu();
      if (c) { if (G[k]) refreshAll(); else loadGender(c); } else drawToggle();
      if (!$('#bub-g')) buildToggle();
    }, 400);
    return true;
  }
  window.LCXBUB = { version: 1, gender: gNow, textOf: textOf };
  (function wait(n) { if (build()) return; if (n > 200) return; setTimeout(function () { wait(n + 1); }, 150); })(0);
})();

/* LoCarb "المحادثات" — iPhone layout v1 (Badr approved 14/11/2026). Loaded after index.html's app, attach.js and ux.js; only layout, no data logic.
 *  - phone chat header: one line (back · avatar · name · ⋯). Search, bot on/off, refresh, ✅ انتهت المحادثة and ℹ️ move into the ⋯ menu,
 *    which just presses the real (hidden) buttons, so their own logic and states stay the same.
 *  - greeting chips stay hidden until ⚡ is tapped (with an empty box; with text in the box ⚡ still opens the quick replies).
 *  - 16px inputs (no iOS zoom), safe areas (notch / home bar), 85% bubbles, sending ⏳ / failed ⚠️ bubbles.
 */
(function () {
  'use strict';
  if (window.LCXSPEED) return;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var NARROW = 640;
  var CSS = ''
    + '#s-app{padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)}'
    + '#msgs .m{max-width:85%}'
    + '#msgs .m.sp-pending{opacity:.72}#msgs .m.sp-failed{outline:1px solid var(--bad)}'
    + '.cust-open{padding:4px 12px;border-radius:99px;border:1px solid var(--line);font-size:.8rem;font-weight:600;color:var(--fg-soft);white-space:nowrap}'
    + '#chips:not(.sp-on){display:none!important}'
    + '#lcx-slash-btn[aria-pressed="true"]{border-color:var(--orange)}'
    + '#lcx-info{padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}'
    + '.lcx-tabs #window{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;color:var(--fg-faint)}'
    + '#sp-more{display:none}'
    + '#sp-menu{position:fixed;z-index:150;min-width:220px;max-width:calc(100vw - 16px);background:var(--ink-2);border:1px solid var(--line);border-radius:14px;box-shadow:0 10px 30px rgba(0,0,0,.4);padding:6px;display:none}'
    + '#sp-menu.on{display:block}'
    + '#sp-menu button{display:flex;gap:10px;align-items:center;width:100%;text-align:start;padding:11px 12px;border-radius:10px;font-size:15px;color:var(--fg)}'
    + '#sp-menu button:active{background:var(--ink-3)}#sp-menu button[hidden]{display:none}'
    + '@media (max-width:760px){input,textarea,select{font-size:16px!important}}'
    + '@media (max-width:' + NARROW + 'px){'
    + '#chat-bar{gap:6px;padding-inline:8px;flex-wrap:nowrap}'
    + '#chat-bar>#c-mute,#chat-bar>#c-reload,#chat-bar>#lcx-end,#chat-bar>#lcx-sbtn,#chat-bar>#lcx-ibtn{display:none!important}'
    + '#chat-bar #sp-more{display:grid}'
    + '#chat-bar .av{width:34px;height:34px;font-size:.9rem}#chat-bar .av .ch{width:15px;height:15px;font-size:.5rem}'
    + '#chat-bar .t{min-width:0}#chat-bar #c-sub{display:none}'
    + '#c-cust{padding:5px 10px;gap:5px}'
    + '#msgs{padding:10px 8px}'
    + '#composer{padding:6px 8px max(6px,env(safe-area-inset-bottom));gap:4px}'
    + '#composer .row{gap:6px}'
    + '#composer textarea{min-height:42px;padding:9px 12px}'
    + '}';

  function build() {
    var bar = $('#chat-bar'); if (!bar || !$('#lcx-end') || !$('#composer.lcx')) return false;
    var st = document.createElement('style'); st.id = 'sp-css'; st.textContent = CSS; document.head.appendChild(st);

    /* ⋯ menu */
    var more = document.createElement('button');
    more.type = 'button'; more.id = 'sp-more'; more.className = 'icon'; more.textContent = '⋯';
    more.setAttribute('aria-label', 'خيارات المحادثة'); more.setAttribute('aria-haspopup', 'menu'); more.setAttribute('aria-expanded', 'false');
    bar.appendChild(more);
    var menu = document.createElement('div'); menu.id = 'sp-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'خيارات المحادثة');
    document.body.appendChild(menu);
    var ITEMS = [
      { t: 'lcx-end', label: function (b) { return b.classList.contains('on') ? '↩️ انتهت · افتحها من جديد' : '✅ انتهت المحادثة'; } },
      { t: 'c-mute', label: function (b) { return b.classList.contains('muted') ? '🤖 رجّع البوت يرد هنا' : '🔇 سكّت البوت هنا'; } },
      { t: 'lcx-ibtn', label: function () { return 'ℹ️ معلومات العميل والمحادثة'; } },
      { t: 'lcx-sbtn', label: function () { return '🔍 دوّر في المحادثة'; } },
      { t: 'c-reload', label: function () { return '↻ تحديث المحادثة'; } }
    ];
    function close() { menu.classList.remove('on'); more.setAttribute('aria-expanded', 'false'); }
    function open() {
      menu.innerHTML = ITEMS.map(function (it) {
        var b = document.getElementById(it.t); if (!b || b.hidden) return '';
        return '<button type="button" role="menuitem" data-t="' + it.t + '"' + (b.disabled ? ' disabled' : '') + '>' + it.label(b) + '</button>';
      }).join('');
      var r = more.getBoundingClientRect();
      menu.style.top = (r.bottom + 6) + 'px';
      menu.style.left = '8px'; menu.style.right = 'auto';   // RTL page: the ⋯ button sits on the left
      menu.classList.add('on'); more.setAttribute('aria-expanded', 'true');
      var f = $('button', menu); if (f) f.focus();
    }
    more.addEventListener('click', function (e) { e.stopPropagation(); if (menu.classList.contains('on')) close(); else open(); });
    menu.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-t]'); if (!b) return;
      var real = document.getElementById(b.dataset.t); close();
      if (real) real.click();
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('#sp-menu') && !e.target.closest('#sp-more')) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
    window.addEventListener('resize', close);

    /* ⚡ = greeting chips (empty box) */
    var chips = $('#chips');
    document.addEventListener('click', function (e) {
      var z = e.target.closest && e.target.closest('#lcx-slash-btn'); if (!z || !chips) return;
      var t = $('#text'); if (t && t.value.trim()) return;   // text in the box → the quick replies list, as before
      e.preventDefault(); e.stopImmediatePropagation();
      var on = !chips.classList.contains('sp-on');
      chips.classList.toggle('sp-on', on); z.setAttribute('aria-pressed', String(on));
      if (on && chips.hidden && window.LCX && LCX.cur && LCX.cur()) chips.hidden = false;
    }, true);
    if (chips) chips.addEventListener('click', function (e) { if (e.target.closest('button')) { chips.classList.remove('sp-on'); var z = $('#lcx-slash-btn'); z && z.setAttribute('aria-pressed', 'false'); } });

    /* a new chat: menu closed, chips folded */
    var last = null;
    setInterval(function () {
      var c = window.LCX && LCX.cur ? LCX.cur() : null; var k = c ? c.key : null;
      if (k === last) return; last = k; close();
      if (chips) chips.classList.remove('sp-on'); var z = $('#lcx-slash-btn'); z && z.setAttribute('aria-pressed', 'false');
    }, 500);
    return true;
  }
  window.LCXSPEED = { version: 1 };
  (function wait(n) { if (build()) return; if (n > 200) return; setTimeout(function () { wait(n + 1); }, 150); })(0);
})();

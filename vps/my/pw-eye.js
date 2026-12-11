/* LoCarb pw-eye.js - show/hide eye button on every password field. No deps, ES5. */
(function () {
  if (window.__pwEyeLoaded) return;
  window.__pwEyeLoaded = true;

  var EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  var SHOW = 'إظهار كلمة السر'; /* إظهار كلمة السر */
  var HIDE = 'إخفاء كلمة السر'; /* إخفاء كلمة السر */

  function cs(el) { return window.getComputedStyle(el); }

  function enhance(input) {
    if (!input || input.getAttribute('data-eye')) return;
    var parent = input.parentNode;
    if (!parent) return;
    input.setAttribute('data-eye', '1');

    var st = cs(input);
    var rtl = st.direction === 'rtl';
    var side = rtl ? 'left' : 'right';

    /* wrapper keeps the button positioned inside the field */
    var wrap = document.createElement('span');
    wrap.className = 'pw-eye-wrap';
    var isBlock = st.display === 'block' || st.display === 'flex' || st.display === 'grid';
    var pw = parent.clientWidth;
    if (!isBlock && pw && input.offsetWidth >= pw * 0.9) isBlock = true;
    wrap.style.position = 'relative';
    wrap.style.display = isBlock ? 'block' : 'inline-block';
    var full = pw && input.offsetWidth >= pw * 0.9;
    if (isBlock && !full && input.offsetWidth) wrap.style.width = input.offsetWidth + 'px';
    if (st.flexGrow && st.flexGrow !== '0') { wrap.style.flex = st.flex; wrap.style.minWidth = '0'; }
    if (st.gridArea && st.gridArea !== 'auto / auto / auto / auto' && st.gridArea !== 'auto') wrap.style.gridArea = st.gridArea;
    wrap.style.verticalAlign = 'middle';
    /* move the input's outer margins to the wrapper so layout stays the same */
    wrap.style.marginTop = st.marginTop; wrap.style.marginBottom = st.marginBottom;
    wrap.style.marginLeft = st.marginLeft; wrap.style.marginRight = st.marginRight;
    parent.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.style.setProperty('margin', '0', 'important');
    if (isBlock) input.style.setProperty('display', 'block', 'important');
    if (isBlock && (full || input.offsetWidth)) { input.style.setProperty('width', '100%', 'important'); input.style.setProperty('box-sizing', 'border-box', 'important'); }

    var pad = parseFloat(st['padding' + (rtl ? 'Left' : 'Right')]) || 0;
    if (pad < 40) input.style.setProperty('padding-' + side, '40px', 'important');

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye-btn';
    btn.setAttribute('aria-label', SHOW);
    btn.setAttribute('title', SHOW);
    btn.setAttribute('tabindex', '0');
    btn.innerHTML = EYE;
    var s = btn.style;
    s.position = 'absolute'; s.top = '50%'; s[side] = '0';
    s.transform = 'translateY(-50%)';
    s.width = '40px'; s.height = '40px'; s.minWidth = '40px'; s.minHeight = '40px';
    s.padding = '0'; s.margin = '0'; s.border = '0'; s.background = 'transparent';
    s.boxShadow = 'none'; s.display = 'flex'; s.alignItems = 'center'; s.justifyContent = 'center';
    s.cursor = 'pointer'; s.color = st.color || 'currentColor'; s.opacity = '0.7'; s.zIndex = '2';
    s.lineHeight = '0'; s.borderRadius = '0';
    s.webkitTapHighlightColor = 'transparent';

    btn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      var showing = input.type === 'text';
      var start = input.selectionStart, end = input.selectionEnd;
      input.type = showing ? 'password' : 'text';
      btn.innerHTML = showing ? EYE : EYE_OFF;
      btn.setAttribute('aria-label', showing ? SHOW : HIDE);
      btn.setAttribute('title', showing ? SHOW : HIDE);
      try {
        input.focus();
        if (start != null) input.setSelectionRange(start, end);
      } catch (err) {}
    });
    wrap.appendChild(btn);
  }

  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.tagName === 'INPUT' && root.type === 'password') { enhance(root); return; }
    var list = root.querySelectorAll('input[type="password"]:not([data-eye])');
    for (var i = 0; i < list.length; i++) enhance(list[i]);
  }

  function start() {
    scan(document);
    if (window.MutationObserver) {
      new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i];
          if (m.type === 'attributes') { scan(m.target); continue; }
          for (var j = 0; j < m.addedNodes.length; j++) {
            if (m.addedNodes[j].nodeType === 1) scan(m.addedNodes[j]);
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['type'] });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

/* LoCarb: sign in with a WhatsApp code (vacuum shop + حسابي). Badr, 2 Dec 2026.
   LCVWA.mount(el, supabaseClient, { lang: 'ar'|'en', onDone: fn })
   The state (number typed, code step) survives re-renders of the host page. */
(function () {
  var FN = 'https://kuvccaqlyyskuvwoykbs.supabase.co/functions/v1/vac-wa-login';
  var S = { step: 'phone', phone: '', msg: '', busy: false, until: 0 };
  var timer = null;
  function css() {
    if (document.getElementById('wal-css')) return;
    var s = document.createElement('style'); s.id = 'wal-css';
    s.textContent =
      '.wlg{display:grid;gap:8px;margin:4px 0 10px;text-align:start}' +
      '.wlg label{font-size:.85rem;color:var(--muted,#5C6352)}' +
      '.wlg input{width:100%;box-sizing:border-box;font:inherit;font-size:1.15rem;padding:12px 14px;border-radius:14px;border:1px solid var(--line,rgba(22,25,15,.15));background:var(--surface,#fff);color:var(--ink,#16190F);text-align:center;letter-spacing:.06em}' +
      '.wlg input.code{letter-spacing:.5em;font-weight:700}' +
      '.wlg .wbtn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;border:0;border-radius:14px;padding:13px 14px;font:inherit;font-weight:700;font-size:1rem;cursor:pointer;background:#1FA855;color:#fff}' +
      '.wlg .wbtn[disabled]{opacity:.6;cursor:default}' +
      '.wlg .wlink{background:none;border:0;padding:4px;font:inherit;font-size:.88rem;color:var(--muted,#5C6352);text-decoration:underline;cursor:pointer}' +
      '.wlg .wlink[disabled]{text-decoration:none;cursor:default;opacity:.7}' +
      '.wlg .werr{color:var(--danger,#B3261E);font-size:.9rem;min-height:1.2em}' +
      '.wlg .wok{color:var(--leaf,#3E8E41);font-size:.9rem}' +
      '.wlg .wrow{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}' +
      '.wlg-or{display:flex;align-items:center;gap:10px;color:var(--muted,#5C6352);font-size:.85rem;margin:6px 0}' +
      '.wlg-or:before,.wlg-or:after{content:"";flex:1;height:1px;background:var(--line,rgba(22,25,15,.12))}';
    document.head.appendChild(s);
  }
  var WA = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.700-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.3.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.2s1 2.6 1.1 2.7c.1.2 1.9 2.9 4.6 4 1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.3z"/></svg>';
  function digits(v) {
    return String(v || '').replace(/[٠-٩]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(d); })
      .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); }).replace(/\D/g, '');
  }
  function phoneOf(v) { return digits(v).replace(/^(00965|965)(?=\d{8}$)/, ''); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function msgFor(e, d, T) {
    d = d || {};
    switch (e) {
      case 'bad_phone': return T('اكتب رقم موبايل كويتي ٨ أرقام.', 'Enter an 8-digit Kuwait mobile number.');
      case 'wait': return T('انطر ' + (d.wait || 45) + ' ثانية وطلب الكود مرة ثانية.', 'Wait ' + (d.wait || 45) + ' seconds and ask again.');
      case 'too_many': return T('طلبت الكود وايد. جرّب بعد شوي.', 'Too many requests. Try again a bit later.');
      case 'send_failed': return T('ما قدرنا نرسل الكود على الواتساب الحين. تأكد إن الرقم عليه واتساب، أو ادخل بحساب Google.', 'We could not send the code on WhatsApp. Check the number has WhatsApp, or use Google.');
      case 'bad_code': return T('الكود ٦ أرقام.', 'The code is 6 digits.');
      case 'wrong': return T('الكود غلط' + (d.left ? '، باقي لك ' + d.left + ' محاولات.' : '.'), 'Wrong code' + (d.left ? ', ' + d.left + ' tries left.' : '.'));
      case 'expired': return T('الكود انتهى. اطلب كود جديد.', 'The code expired. Ask for a new one.');
      case 'staff': return T('هالرقم مربوط بحساب موظف. ادخل بحساب Google.', 'This number belongs to a staff account. Use Google sign-in.');
      case 'taken': return T('هالرقم مربوط بحساب ثاني. كلّمنا على الواتساب.', 'This number is linked to another account. Message us on WhatsApp.');
      case 'net': return T('النت مقطوع أو ضعيف. جرّب مرة ثانية.', 'Connection problem. Try again.');
      default: return T('صار خطأ. جرّب مرة ثانية.', 'Something went wrong. Try again.');
    }
  }

  async function call(body) {
    try {
      var r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      var j = {}; try { j = await r.json(); } catch (e) {}
      return j;
    } catch (e) { return { ok: false, error: 'net' }; }
  }

  function mount(el, au, opts) {
    if (!el) return;
    opts = opts || {};
    var ar = (opts.lang || document.documentElement.lang || 'ar') !== 'en';
    var T = function (a, e) { return ar ? a : e; };
    css();
    function left() { return Math.max(0, Math.ceil((S.until - Date.now()) / 1000)); }
    function againText(w) { return w > 0 ? T('إرسال مرة ثانية بعد ' + w + ' ثانية', 'Resend in ' + w + 's') : T('إرسال الكود مرة ثانية', 'Resend the code'); }
    function draw() {
      var h = '<div class="wlg">';
      if (S.step === 'phone') {
        h += '<label for="wal-ph">' + T('رقم موبايلك (عليه واتساب)', 'Your mobile number (on WhatsApp)') + '</label>' +
          '<input id="wal-ph" inputmode="tel" dir="ltr" autocomplete="tel" placeholder="9xxxxxxx" value="' + esc(S.phone) + '">' +
          '<div class="werr" role="alert">' + esc(S.msg) + '</div>' +
          '<button class="wbtn" type="button" id="wal-send"' + (S.busy ? ' disabled' : '') + '>' + WA + (S.busy ? T('نرسل الكود...', 'Sending...') : T('أرسل لي كود على الواتساب', 'Send me a WhatsApp code')) + '</button>';
      } else {
        var w = left();
        h += '<div class="wok">' + T('أرسلنا كود من ٦ أرقام على واتساب الرقم ', 'We sent a 6-digit code on WhatsApp to ') + '<b dir="ltr">' + esc(S.phone) + '</b></div>' +
          '<label for="wal-code">' + T('اكتب الكود', 'Enter the code') + '</label>' +
          '<input id="wal-code" class="code" inputmode="numeric" dir="ltr" autocomplete="one-time-code" maxlength="6" placeholder="------">' +
          '<div class="werr" role="alert">' + esc(S.msg) + '</div>' +
          '<button class="wbtn" type="button" id="wal-go"' + (S.busy ? ' disabled' : '') + '>' + (S.busy ? T('لحظة...', 'One moment...') : T('دخول', 'Sign in')) + '</button>' +
          '<div class="wrow"><button class="wlink" type="button" id="wal-again"' + (w > 0 || S.busy ? ' disabled' : '') + '>' + againText(w) + '</button>' +
          '<button class="wlink" type="button" id="wal-edit">' + T('غيّر الرقم', 'Change number') + '</button></div>';
      }
      h += '</div>';
      el.innerHTML = h;
      var ph = el.querySelector('#wal-ph'), cd = el.querySelector('#wal-code');
      if (ph) { ph.oninput = function () { S.phone = ph.value; }; ph.onkeydown = function (e) { if (e.key === 'Enter') send(); }; el.querySelector('#wal-send').onclick = function () { send(); }; }
      if (cd) {
        cd.oninput = function () { var v = digits(cd.value).slice(0, 6); if (cd.value !== v) cd.value = v; if (v.length === 6 && !S.busy) verify(v); };
        cd.onkeydown = function (e) { if (e.key === 'Enter') verify(digits(cd.value)); };
        el.querySelector('#wal-go').onclick = function () { verify(digits(cd.value)); };
        el.querySelector('#wal-again').onclick = function () { send(true); };
        el.querySelector('#wal-edit').onclick = function () { S.step = 'phone'; S.msg = ''; draw(); };
        if (!S.busy) setTimeout(function () { try { cd.focus(); } catch (e) {} }, 50);
      }
    }
    function tick() {
      if (timer) clearInterval(timer);
      timer = setInterval(function () {
        if (!el.isConnected) { clearInterval(timer); timer = null; return; }
        var b = el.querySelector('#wal-again');
        if (!b) return;
        var w = left();
        b.disabled = w > 0; b.textContent = againText(w);
        if (w <= 0) { clearInterval(timer); timer = null; }
      }, 1000);
    }
    async function send(again) {
      var p = phoneOf(S.phone);
      if (!/^[24569]\d{7}$/.test(p)) { S.msg = msgFor('bad_phone', null, T); draw(); return; }
      S.phone = p; S.busy = true; S.msg = ''; draw();
      var j = await call({ action: 'send', phone: p });
      S.busy = false;
      if (j && j.ok) { S.step = 'code'; S.until = Date.now() + 45000; S.msg = again ? T('أرسلنا كود جديد.', 'New code sent.') : ''; draw(); tick(); return; }
      if (j && j.error === 'wait') { S.until = Date.now() + (j.wait || 45) * 1000; }
      S.msg = msgFor(j && j.error, j, T); draw(); if (S.step === 'code') tick();
    }
    async function verify(code) {
      if (!/^\d{6}$/.test(code)) { S.msg = msgFor('bad_code', null, T); draw(); return; }
      S.busy = true; S.msg = ''; draw();
      var j = await call({ action: 'verify', phone: S.phone, code: code });
      if (!j || !j.ok || !j.token_hash) { S.busy = false; S.msg = msgFor(j && j.error, j, T); draw(); return; }
      var r = await au.auth.verifyOtp({ token_hash: j.token_hash, type: 'magiclink' });
      S.busy = false;
      if (r.error) { S.msg = msgFor('server', null, T); draw(); return; }
      S.step = 'phone'; S.msg = ''; S.until = 0;
      if (typeof opts.onDone === 'function') opts.onDone();
    }
    draw();
    if (S.step === 'code') tick();
  }
  window.LCVWA = { mount: mount };
})();

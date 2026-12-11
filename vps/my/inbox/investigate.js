/* LoCarb "المحادثات" — 🔎 ابحث في الموضوع v1 (Badr approved 18/11/2026). Loaded after bubble.js; the app's own code is untouched.
 *  A button next to ✨ رد مقترح (AI bar; on phones the AI bar scrolls sideways, and the same action is also inside 🤖 إجراءات ▾).
 *  It asks the edge function inbox-investigate (read-only) to read the chat, find the business line and look up the real data
 *  (subscriptions / vacuum orders / restaurants), then shows a sheet: diagnosis, facts, likely cause, suggested reply, next step.
 *  «حط الرد في الخانة» only fills the reply box — nothing is ever sent from here.
 */
(function () {
  'use strict';
  if (window.LCXINV) return; window.LCXINV = 1;
  var URL_INV = 'https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/inbox-investigate';
  var LABEL = '🔎 ابحث في الموضوع';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var cur = function () { try { return window.LCX && LCX.cur ? LCX.cur() : null; } catch (e) { return null; } };
  var toast = function (t, bad) { try { if (window.LCX && LCX.toast) return LCX.toast(t, bad); } catch (e) { /* none */ } };
  var gender = function () { var g = $('#bub-g'); if (!g) return undefined; return $('[data-g="f"][aria-pressed="true"]', g) ? 'f' : 'm'; };

  var css = ''
    + '#lcx-inv{white-space:nowrap}'
    + '#lcx-inv[disabled]{opacity:.6;cursor:wait}'
    + '#inv-scrim{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:300;display:none}'
    + '#inv-sheet{position:fixed;z-index:301;left:0;right:0;bottom:0;max-height:86vh;max-height:86dvh;display:none;flex-direction:column;'
    + 'background:var(--ink-2,#20251A);color:var(--fg,#F4F6EE);border-top:1px solid var(--line,rgba(255,255,255,.12));border-radius:18px 18px 0 0;'
    + 'box-shadow:0 -10px 40px rgba(0,0,0,.45);font-family:var(--body,system-ui);direction:rtl;padding-bottom:env(safe-area-inset-bottom)}'
    + '@media (min-width:900px){#inv-sheet{left:auto;right:24px;bottom:24px;width:520px;border-radius:18px;border:1px solid var(--line,rgba(255,255,255,.12));max-height:80vh}}'
    + '#inv-sheet.on,#inv-scrim.on{display:flex}#inv-scrim.on{display:block}'
    + '#inv-sheet header{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line,rgba(255,255,255,.12))}'
    + '#inv-sheet header b{flex:1;font-size:15px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
    + '#inv-sheet header button{background:none;border:0;color:inherit;font-size:20px;width:36px;height:36px;border-radius:50%;cursor:pointer}'
    + '#inv-body{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:12px 14px 16px;font-size:14px;line-height:1.65;overflow-wrap:anywhere}'
    + '#inv-body .inv-diag{background:var(--ink-3,#2A3022);border-radius:12px;padding:10px 12px;margin-bottom:10px}'
    + '#inv-body .inv-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 10px}'
    + '#inv-body .inv-chip{font-size:12px;border:1px solid var(--line,rgba(255,255,255,.15));border-radius:999px;padding:2px 10px}'
    + '#inv-body .inv-chip.sec{background:var(--orange,#FF7700);color:#16190F;border-color:transparent;font-weight:600}'
    + '#inv-body .inv-chip.flag{border-color:var(--warn,#FFB547);color:var(--warn,#FFB547)}'
    + '#inv-body h4{margin:12px 0 4px;font-size:13px;color:var(--fg-soft,rgba(244,246,238,.7));font-weight:600}'
    + '#inv-body ul{margin:0;padding-inline-start:18px}#inv-body li{margin:2px 0}'
    + '#inv-body .inv-cause{border-inline-start:3px solid var(--bad,#FF6B5B);padding:4px 10px;background:rgba(255,107,91,.08);border-radius:6px}'
    + '#inv-body .inv-warn{border-inline-start:3px solid var(--warn,#FFB547);padding:4px 10px;background:rgba(255,181,71,.08);border-radius:6px;margin:6px 0}'
    + '#inv-body .inv-reply{white-space:pre-wrap;background:rgba(47,176,107,.12);border:1px solid rgba(47,176,107,.35);border-radius:12px;padding:10px 12px}'
    + '#inv-body .inv-next{border-inline-start:3px solid var(--ok,#57C46B);padding:4px 10px;background:rgba(87,196,107,.08);border-radius:6px}'
    + '#inv-body details{margin-top:10px;font-size:12.5px;color:var(--fg-soft,rgba(244,246,238,.75))}#inv-body summary{cursor:pointer}'
    + '#inv-body .inv-muted{font-size:12px;color:var(--fg-faint,rgba(244,246,238,.45));margin-top:8px}'
    + '#inv-actions{display:flex;gap:8px;padding:10px 14px;border-top:1px solid var(--line,rgba(255,255,255,.12));flex-wrap:wrap}'
    + '#inv-actions button{flex:1;min-width:120px;border:1px solid var(--line,rgba(255,255,255,.15));background:var(--ink-3,#2A3022);color:inherit;'
    + 'border-radius:999px;padding:10px 12px;font:inherit;font-size:14px;cursor:pointer}'
    + '#inv-actions button.pri{background:var(--wa,#2FB06B);border-color:transparent;color:#fff;font-weight:600}'
    + '#inv-actions button[disabled]{opacity:.5;cursor:default}'
    + '#inv-body .inv-load{display:flex;align-items:center;gap:10px;padding:18px 4px}'
    + '#inv-body .inv-spin{width:22px;height:22px;border-radius:50%;border:3px solid rgba(255,255,255,.2);border-top-color:var(--orange,#FF7700);animation:invs 1s linear infinite}'
    + '@keyframes invs{to{transform:rotate(360deg)}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var scrim = document.createElement('div'); scrim.id = 'inv-scrim';
  var sheet = document.createElement('div'); sheet.id = 'inv-sheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', 'نتيجة البحث في الموضوع');
  sheet.innerHTML = '<header><b id="inv-title">🔎 البحث في الموضوع</b><button type="button" id="inv-x" aria-label="إغلاق">✕</button></header>'
    + '<div id="inv-body"></div><div id="inv-actions" hidden><button type="button" class="pri" id="inv-fill">✍️ حط الرد في الخانة</button><button type="button" id="inv-copy">📋 نسخ الرد</button><button type="button" id="inv-again">🔄 ابحث مرة ثانية</button></div>';
  document.body.appendChild(scrim); document.body.appendChild(sheet);

  var RUN = 0, LAST = null, LAST_KEY = null, BUSY = false, TIMER = null;
  function open() { scrim.classList.add('on'); sheet.classList.add('on'); }
  function close() { scrim.classList.remove('on'); sheet.classList.remove('on'); if (TIMER) { clearInterval(TIMER); TIMER = null; } }
  scrim.addEventListener('click', close); $('#inv-x', sheet).addEventListener('click', close);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet.classList.contains('on')) close(); });

  function setBtns(dis, txt) {
    var b = $('#lcx-inv'); if (b) { b.disabled = dis; b.textContent = txt; }
    var m = $('#lcx-inv-m'); if (m) m.disabled = dis;
  }
  function chatName(c) { return c ? (c.name || c.key || '') : ''; }

  function draw(r, c) {
    var h = '';
    h += '<div class="inv-chips"><span class="inv-chip sec">' + esc(r.section || 'غير واضح') + '</span>'
      + (r.maybe || []).map(function (x) { return '<span class="inv-chip">محتمل: ' + esc(x) + '</span>'; }).join('')
      + (r.flags || []).map(function (x) { return '<span class="inv-chip flag">⚠️ ' + esc(x) + '</span>'; }).join('') + '</div>';
    h += '<div class="inv-diag">' + esc(r.diagnosis || '') + '</div>';
    (r.warnings || []).forEach(function (w) { h += '<div class="inv-warn">' + esc(w) + '</div>'; });
    if ((r.facts || []).length) h += '<h4>📌 الحقائق</h4><ul>' + r.facts.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    if (r.problem && r.cause) h += '<h4>🧩 السبب المحتمل</h4><div class="inv-cause">' + esc(r.cause) + '</div>';
    if (r.reply) h += '<h4>💬 الرد المقترح ' + (r.gender === 'f' ? '(👩)' : r.gender === 'm' ? '(👨)' : '') + '</h4><div class="inv-reply">' + esc(r.reply) + '</div>';
    if (r.next) h += '<h4>➡️ الخطوة الجاية لك</h4><div class="inv-next">' + esc(r.next) + '</div>';
    if ((r.searched || []).length) h += '<details><summary>🔍 وين دوّرت</summary><ul>' + r.searched.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></details>';
    if ((r.data_lines || []).length) h += '<details><summary>🗂️ البيانات اللي لقيتها (كاملة)</summary><ul>' + r.data_lines.filter(function (x) { return !/^==/.test(x); }).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></details>';
    h += '<div class="inv-muted">قراءة بس، ما انرسل شي للعميل. راجع الرد قبل ما ترسله' + (r.ms ? ' · ' + Math.round(r.ms / 100) / 10 + ' ث' : '') + '</div>';
    $('#inv-body').innerHTML = h;
    $('#inv-title').textContent = '🔎 ' + chatName(c);
    $('#inv-actions').hidden = false;
    $('#inv-fill').disabled = !r.reply; $('#inv-copy').disabled = !r.reply;
  }

  async function run() {
    var c = cur(); if (!c || !c.jid) { toast('افتح محادثة أول', true); return; }
    if (BUSY) { open(); return; }
    if (LAST && LAST_KEY === c.key && LAST._at && Date.now() - LAST._at < 60e3) { draw(LAST, c); open(); return; }   // just ran for this chat
    BUSY = true; var my = ++RUN; var t0 = Date.now();
    setBtns(true, '🔎 بدوّر…');
    $('#inv-title').textContent = '🔎 ' + chatName(c);
    $('#inv-actions').hidden = true;
    $('#inv-body').innerHTML = '<div class="inv-load"><div class="inv-spin"></div><div><b>بدوّر في الأنظمة…</b><br><span id="inv-sec">0</span> ث — أقرا المحادثة، الاشتراكات، طلبات الفاكيوم (عادة 10–20 ثانية)</div></div>';
    open();
    if (TIMER) clearInterval(TIMER);
    TIMER = setInterval(function () { var s = $('#inv-sec'); if (s) s.textContent = Math.round((Date.now() - t0) / 1000); }, 1000);
    var j = null;
    try { j = await LCX.api({ jid: c.jid, gender: gender() }, URL_INV); }
    catch (e) { j = null; }
    if (TIMER) { clearInterval(TIMER); TIMER = null; }
    BUSY = false; setBtns(false, LABEL);
    if (my !== RUN) return;
    if (!j || !j.ok) {
      $('#inv-body').innerHTML = '<div class="inv-warn">ما قدرت أكمل البحث' + (j && j.error ? ': ' + esc(j.error) : '') + '. جرّب مرة ثانية بعد شوي.</div>';
      $('#inv-actions').hidden = false; $('#inv-fill').disabled = true; $('#inv-copy').disabled = true;
      return;
    }
    j._at = Date.now(); LAST = j; LAST_KEY = c.key;
    var now = cur();
    draw(j, c);
    if (now && now.key !== c.key) toast('النتيجة لمحادثة ' + chatName(c) + ' (مو المفتوحة الحين)');
  }

  $('#inv-fill').addEventListener('click', function () {
    if (!LAST || !LAST.reply) return;
    var c = cur(); if (!c || c.key !== LAST_KEY) { toast('افتح نفس المحادثة أول عشان أحط الرد', true); return; }
    var t = $('#text'); if (!t) return;
    if (t.value.trim() && t.value.trim() !== LAST.reply.trim() && !confirm('فيه كلام مكتوب في الخانة. أبدله بالرد المقترح؟')) return;
    t.value = LAST.reply;
    t.dispatchEvent(new Event('input', { bubbles: true }));   // the app saves the draft + resizes the box
    close(); try { t.focus(); } catch (e) { /* fine */ }
    toast('راجعه وعدّل قبل ما تبعت');
  });
  $('#inv-copy').addEventListener('click', function () {
    if (!LAST || !LAST.reply) return;
    (navigator.clipboard ? navigator.clipboard.writeText(LAST.reply) : Promise.reject()).then(function () { toast('انسخ ✅'); }, function () { toast('ما قدرت أنسخ', true); });
  });
  $('#inv-again').addEventListener('click', function () { LAST = null; run(); });

  function mount() {
    var sug = $('#suggest'); if (!sug) return false;
    if (!$('#lcx-inv')) {
      var b = document.createElement('button'); b.type = 'button'; b.id = 'lcx-inv'; b.className = 'lcx-btn'; b.textContent = LABEL;
      b.title = 'يقرا المحادثة ويدوّر في بيانات العميل (اشتراكات، فاكيوم، مطاعم) ويقترح رد'; b.addEventListener('click', run);
      sug.insertAdjacentElement('afterend', b);
    }
    var act = $('#lcx-act-btn'); var pop = act && act.parentNode ? $('.lcx-pop', act.parentNode) : null;
    if (pop && !$('#lcx-inv-m')) {
      var m = document.createElement('button'); m.type = 'button'; m.id = 'lcx-inv-m'; m.setAttribute('role', 'menuitem'); m.textContent = LABEL;
      m.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); try { act.click(); } catch (x) { /* close the menu */ } run(); });
      pop.insertBefore(m, pop.firstChild);
    }
    return true;
  }
  if (!mount()) {
    var tries = 0; var iv = setInterval(function () { if (mount() || ++tries > 40) clearInterval(iv); }, 250);
  }
  // ux.js may rebuild the composer: re-mount if the button disappears
  new MutationObserver(function () { if ($('#suggest') && !$('#lcx-inv')) mount(); }).observe(document.body, { childList: true, subtree: true });
})();

/* LoCarb "المحادثات" — UX layer v1 (Badr 14/11/2026, inbox redesign, Rabt-style).
 * Loaded after the app (index.html) and attach.js. Adds, without touching the app's own logic:
 *  - 3-pane desktop layout (list | chat | info panel), tablet slide-over, phone full-screen info
 *  - right info panel: customer (cust_detail) + conversation stats + channel + activity + media & files + internal notes
 *  - composer: tabs رسالة | ملاحظة داخلية, ⚡ quick replies (also by typing "/"), 😊 emoji, 📎, 🎤
 *  - AI bar: ✨ رد مقترح (the app's own button) · 📝 لخّص · 🎭 غيّر الأسلوب · 🤖 إجراءات (drafts only, never sent)
 *  - search in chat, per-agent theme picker 🎨 (localStorage + server prefs)
 *  - v3 (Badr 14/11, speed): the ℹ️ panel (chat_info + cust_detail) loads only while it is open; internal notes come with the chat (messages_fast)
 *    through LCX.notes() / the 'lcx-notes' event, and note positions use LCX.times() (no extra messages call)
 *  - v2 (Badr 14/11): "✅ انتهت المحادثة" in the chat header (inbox-mute end_chat): the chat leaves "مستني رد" until the customer writes again
 * Backend: edge function inbox-mute (actions end_chat, chat_info, note_add, note_del, prefs_get, prefs_set, summarize, rewrite, qr_list, qr_use, cust_detail).
 */
(function () {
  'use strict';
  if (window.LCXUX) return;
  const FN = 'https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const el = (tag, attrs, html) => { const e = document.createElement(tag); for (const k in (attrs || {})) { if (k === 'class') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); } if (html != null) e.innerHTML = html; return e; };
  function token() { try { return JSON.parse(localStorage.getItem('locarb-portal-auth') || '{}').access_token || ''; } catch (e) { return ''; } }
  function userKey() { try { const p = token().split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return String(JSON.parse(atob(p + '='.repeat((4 - p.length % 4) % 4))).sub || 'x'); } catch (e) { return 'x'; } }
  async function call(fn, body) {
    const r = await fetch(FN + fn, { method: 'POST', headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  }
  const mute = (b) => call('inbox-mute', b);
  function toast(t) { try { if (window.LCX && LCX.toast) return LCX.toast(t); } catch (e) {} const d = el('div', { class: 'lcx-toast' }, esc(t)); document.body.appendChild(d); setTimeout(() => d.remove(), 2600); }
  const cur = () => { try { return window.LCX && LCX.cur ? LCX.cur() : null; } catch (e) { return null; } };
  const AR = (n) => String(n);
  function rel(at) {
    if (!at) return '—'; const s = (Date.now() - Date.parse(at)) / 1000;
    if (s < 60) return 'الحين'; const m = Math.round(s / 60); if (m < 60) return 'قبل ' + AR(m) + ' دقيقة';
    const h = Math.round(m / 60); if (h < 24) return 'قبل ' + AR(h) + ' ساعة';
    const d = Math.round(h / 24); if (d === 1) return 'أمس'; if (d < 30) return 'قبل ' + AR(d) + ' يوم';
    return fmtDate(at);
  }
  function fmtDate(at, time) { if (!at) return '—'; const d = new Date(at); try { return d.toLocaleDateString('ar-KW-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }) + (time ? ' · ' + d.toLocaleTimeString('ar-KW-u-nu-latn', { hour: 'numeric', minute: '2-digit' }) : ''); } catch (e) { return d.toISOString().slice(0, 10); } }

  /* ================= THEMES ================= */
  const THEMES = {
    locarb: { name: 'لوكارب', sw: ['#16190F', '#FF7700'] },
    light: { name: 'فاتح', sw: ['#F5F6F0', '#E86A00'] },
    midnight: { name: 'كحلي', sw: ['#0B1220', '#4EA1FF'] },
    green: { name: 'أخضر', sw: ['#0E1A14', '#2FB06B'] },
    purple: { name: 'بنفسجي', sw: ['#15111F', '#A77BFF'] },
    contrast: { name: 'تباين عالي', sw: ['#000000', '#FFD400'] },
  };
  const THEME_KEY = () => 'lcx-theme:' + userKey();
  function applyTheme(t, save) {
    if (!THEMES[t]) t = 'locarb';
    document.documentElement.setAttribute('data-lcx-theme', t);
    const meta = $('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', THEMES[t].sw[0]);
    $$('.lcx-theme-opt').forEach((b) => b.setAttribute('aria-checked', b.dataset.t === t ? 'true' : 'false'));
    if (save) { try { localStorage.setItem(THEME_KEY(), t); } catch (e) {} mute({ action: 'prefs_set', prefs: { theme: t } }).catch(() => {}); }
  }

  /* ================= CSS ================= */
  const CSS = `
:root{--b-in:#2A3022;--b-out:#3B4A26;--b-bot:#22344A;--b-note:#FFE7A3;--b-note-fg:#3A2E00;--accent-fg:#16190F;--shadow:0 10px 30px rgba(0,0,0,.35);--r:14px}
html[data-lcx-theme="light"]{--ink:#F5F6F0;--ink-2:#FFFFFF;--ink-3:#E9ECE2;--orange:#E86A00;--fg:#1B1F14;--fg-soft:rgba(27,31,20,.72);--fg-faint:rgba(27,31,20,.5);--line:rgba(27,31,20,.13);--b-in:#FFFFFF;--b-out:#DDEFC9;--b-bot:#DCE8F7;--accent-fg:#fff;--shadow:0 10px 30px rgba(0,0,0,.12);color-scheme:light}
html[data-lcx-theme="midnight"]{--ink:#0B1220;--ink-2:#121B2E;--ink-3:#1B2740;--orange:#4EA1FF;--fg:#EAF1FF;--fg-soft:rgba(234,241,255,.72);--fg-faint:rgba(234,241,255,.46);--line:rgba(234,241,255,.12);--b-in:#18233A;--b-out:#1F3A63;--b-bot:#2A2550;--accent-fg:#06101F}
html[data-lcx-theme="green"]{--ink:#0E1A14;--ink-2:#142219;--ink-3:#1C2E22;--orange:#2FB06B;--fg:#EDF7F0;--fg-soft:rgba(237,247,240,.72);--fg-faint:rgba(237,247,240,.46);--line:rgba(237,247,240,.12);--b-in:#1A2A20;--b-out:#1F4A30;--b-bot:#1E3346;--accent-fg:#06140C}
html[data-lcx-theme="purple"]{--ink:#15111F;--ink-2:#1E1830;--ink-3:#2A2142;--orange:#A77BFF;--fg:#F3EFFF;--fg-soft:rgba(243,239,255,.72);--fg-faint:rgba(243,239,255,.46);--line:rgba(243,239,255,.12);--b-in:#241D38;--b-out:#3A2C63;--b-bot:#1F2F4A;--accent-fg:#120A24}
html[data-lcx-theme="contrast"]{--ink:#000;--ink-2:#0B0B0B;--ink-3:#1C1C1C;--orange:#FFD400;--fg:#FFF;--fg-soft:#FFF;--fg-faint:rgba(255,255,255,.8);--line:rgba(255,255,255,.45);--b-in:#1C1C1C;--b-out:#003B1F;--b-bot:#00264D;--b-note:#FFD400;--b-note-fg:#000;--accent-fg:#000}
html[data-lcx-theme] body{background:var(--ink);color:var(--fg)}
html[data-lcx-theme="light"] .icon,html[data-lcx-theme="light"] .ghost{color:var(--fg)}
/* bubbles */
#msgs .m{transition:background .2s;box-shadow:0 1px 1px rgba(0,0,0,.12)}
#msgs .m.customer{background:var(--b-in)!important;color:var(--fg)}
#msgs .m.team,#msgs .m.agent,#msgs .m.auto{background:var(--b-out)!important;color:var(--fg)}
#msgs .m.bot{background:var(--b-bot)!important;color:var(--fg)}
#c-info{display:none!important}
#msgs .m.lcx-note{background:var(--b-note)!important;color:var(--b-note-fg)!important;align-self:center;max-width:86%;border:1px dashed rgba(0,0,0,.25);border-radius:12px;padding:8px 12px;white-space:pre-wrap;font-size:14px}
#msgs .m.lcx-note small{color:rgba(0,0,0,.6)!important;display:flex;gap:8px;align-items:center;justify-content:space-between}
#msgs .m.lcx-note button{background:none;border:0;color:inherit;cursor:pointer;font:inherit;opacity:.7;padding:0 4px}
#msgs mark.lcx-hit{background:#FFD400;color:#000;border-radius:3px;padding:0 1px}
#msgs mark.lcx-hit.cur{outline:2px solid var(--orange)}
/* focus + buttons */
#s-app button:focus-visible,#lcx-info button:focus-visible,.lcx-pop button:focus-visible{outline:2px solid var(--orange);outline-offset:2px}
.lcx-btn{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--ink-2);color:var(--fg);border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s}
.lcx-btn:hover{border-color:var(--orange)}
.lcx-btn[disabled]{opacity:.5;cursor:progress}
.lcx-ib{width:38px;height:38px;border-radius:12px;border:1px solid var(--line);background:var(--ink-2);color:var(--fg);font-size:17px;display:inline-grid;place-items:center;cursor:pointer;flex:none;transition:background .15s,border-color .15s}
.lcx-ib.lcx-end{width:auto;padding:0 10px;font-size:13px;font-weight:600;gap:2px;display:inline-flex;align-items:center;white-space:nowrap}
.lcx-ib.lcx-end.on{border-color:#2e9e5b;background:rgba(46,158,91,.16)}
@media (max-width:700px){.lcx-ib.lcx-end .lb{display:none}.lcx-ib.lcx-end{width:38px;padding:0;justify-content:center}}
.lcx-ib:hover,.lcx-ib[aria-pressed="true"]{border-color:var(--orange)}
.lcx-ib[aria-pressed="true"]{background:color-mix(in srgb,var(--orange) 18%,var(--ink-2))}
/* header extras */
#chat-bar{gap:8px}
#lcx-search{display:none;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);background:var(--ink-2)}
#lcx-search.on{display:flex}
#lcx-search input{flex:1;min-width:0;background:var(--ink);border:1px solid var(--line);color:var(--fg);border-radius:10px;padding:8px 12px;font:inherit}
#lcx-search .n{font-size:12px;color:var(--fg-faint);min-width:48px;text-align:center}
/* composer */
#composer.lcx{gap:6px}
.lcx-tabs{display:flex;gap:4px;align-items:center}
.lcx-tab{border:0;background:none;color:var(--fg-soft);font:inherit;font-size:13px;padding:6px 12px;border-radius:10px 10px 0 0;cursor:pointer;border-bottom:2px solid transparent}
.lcx-tab[aria-selected="true"]{color:var(--fg);border-bottom-color:var(--orange);font-weight:600}
.lcx-tab.note[aria-selected="true"]{border-bottom-color:#E0B400}
.lcx-tabs .sp{flex:1}
.lcx-tools{display:flex;gap:6px;align-items:center;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;padding:2px 0}
.lcx-tools::-webkit-scrollbar{display:none}
.lcx-tools .lcx-sep{flex:1;min-width:8px}
.lcx-tools .hint{white-space:nowrap;font-size:12px;color:var(--fg-faint);margin-inline-start:4px}
.lcx-ai{display:flex;gap:6px;align-items:center;flex-wrap:nowrap;flex:none}
.lcx-ai #suggest,.lcx-tools #qr{white-space:nowrap;border:1px solid var(--line);border-radius:999px;padding:6px 12px;font-size:13px}
#composer.lcx-note-mode textarea#text{background:color-mix(in srgb,var(--b-note) 22%,var(--ink-2));border-color:#E0B400}
#composer.lcx-note-mode #chips,#composer.lcx-note-mode .lcx-ai{display:none}
#composer.lcx-note-mode #send{background:#E0B400}
.lcx-dd{position:relative;display:inline-block}
.lcx-pop{position:fixed;z-index:160;background:var(--ink-2);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);padding:6px;min-width:190px;display:none}
.lcx-pop.on{display:block}
.lcx-pop button{display:block;width:100%;text-align:start;background:none;border:0;color:var(--fg);font:inherit;font-size:14px;padding:8px 10px;border-radius:8px;cursor:pointer}
.lcx-pop button:hover,.lcx-pop button.sel{background:var(--ink-3)}
#lcx-emoji{display:none;grid-template-columns:repeat(8,1fr);gap:2px;padding:8px;min-width:280px}
#lcx-emoji.on{display:grid}
#lcx-emoji button{font-size:22px;text-align:center;padding:4px}
#lcx-slash{position:absolute;bottom:calc(100% + 4px);inset-inline:10px;max-height:300px;overflow:auto;z-index:70}
#lcx-slash .t{font-weight:600;font-size:13px}
#lcx-slash .b{font-size:12px;color:var(--fg-faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lcx-slash .empty{padding:10px;color:var(--fg-faint);font-size:13px}
#lcx-sum{max-height:38vh;overflow:auto;padding-inline-end:48px!important;margin:0 10px 6px;background:var(--ink-2);border:1px solid var(--line);border-inline-start:3px solid var(--orange);border-radius:12px;padding:10px 12px;font-size:14px;display:none;position:relative}
#lcx-sum.on{display:block}
#lcx-sum h4{margin:0 0 4px;font-size:13px;color:var(--fg-soft)}
#lcx-sum ul{margin:4px 0;padding-inline-start:18px}
#lcx-sum .x{position:absolute;top:6px;inset-inline-end:6px}
/* theme picker */
#lcx-theme-pop{position:fixed;z-index:200;top:64px;inset-inline-start:12px;min-width:220px}
#lcx-theme-pop .lcx-theme-opt{display:flex;align-items:center;gap:10px}
.lcx-sw{display:inline-flex;width:28px;height:18px;border-radius:6px;overflow:hidden;border:1px solid var(--line);flex:none}
.lcx-sw i{flex:1}
.lcx-theme-opt[aria-checked="true"]::after{content:'✓';margin-inline-start:auto;color:var(--orange)}
/* list polish */
#list .chat{transition:background .15s}
#list .chat:hover{background:var(--ink-2)}
#list .chat.on,#list .chat.active,#list .chat[aria-current="true"]{background:var(--ink-3)}
/* info panel */
#lcx-info{display:none;flex-direction:column;background:var(--ink);border-inline-end:1px solid var(--line);min-width:0;overflow:hidden}
#lcx-info .ih{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line);min-height:56px}
#lcx-info .ih b{flex:1;font-size:15px}
#lcx-info .ib{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:12px}
.lcx-card{background:var(--ink-2);border:1px solid var(--line);border-radius:var(--r);padding:12px}
.lcx-card h3{margin:0 0 8px;font-size:12px;letter-spacing:.02em;color:var(--fg-faint);font-weight:600}
.lcx-prof{display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px}
.lcx-av{width:64px;height:64px;border-radius:50%;background:var(--ink-3);display:grid;place-items:center;font-size:26px;font-weight:700;position:relative;color:var(--fg)}
.lcx-av .chb{position:absolute;bottom:0;inset-inline-end:0;width:20px;height:20px;border-radius:50%;display:grid;place-items:center;font-size:11px;color:#fff;border:2px solid var(--ink-2)}
.lcx-av .chb.wa{background:var(--wa)}.lcx-av .chb.ig{background:var(--ig)}
.lcx-prof .nm{font-size:17px;font-weight:700}
.lcx-prof .ph{direction:ltr;color:var(--fg-soft);font-size:14px}
.lcx-pill{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;border:1px solid var(--line)}
.lcx-pill.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 50%,transparent)}
.lcx-pill.bad{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 50%,transparent)}
.lcx-pill.warn{color:var(--warn);border-color:color-mix(in srgb,var(--warn) 50%,transparent)}
.lcx-kv{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;font-size:13px}
.lcx-kv dt{color:var(--fg-faint)}.lcx-kv dd{margin:0;text-align:end}.lcx-kv dd[dir=ltr]{text-align:left}
.lcx-sec{border:1px solid var(--line);border-radius:var(--r);background:var(--ink-2)}
.lcx-sec>summary{list-style:none;cursor:pointer;padding:12px;font-size:12px;font-weight:600;color:var(--fg-faint);display:flex;align-items:center;gap:8px}
.lcx-sec>summary::-webkit-details-marker{display:none}
.lcx-sec>summary::after{content:'▾';margin-inline-start:auto;transition:transform .2s}
.lcx-sec:not([open])>summary::after{transform:rotate(90deg)}
.lcx-sec>div{padding:0 12px 12px}
.lcx-act{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px;font-size:13px}
.lcx-act li{display:grid;grid-template-columns:22px 1fr;gap:6px}
.lcx-act .w{color:var(--fg-soft);font-weight:600}.lcx-act .tm{color:var(--fg-faint);font-size:11px}
.lcx-media{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.lcx-media a{aspect-ratio:1;border-radius:10px;overflow:hidden;background:var(--ink-3);display:grid;place-items:center;text-decoration:none;color:var(--fg);font-size:22px;position:relative;border:1px solid var(--line)}
.lcx-media img{width:100%;height:100%;object-fit:cover}
.lcx-media a small{position:absolute;bottom:2px;inset-inline:2px;font-size:10px;background:rgba(0,0,0,.55);color:#fff;border-radius:6px;padding:0 4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lcx-notes .n{background:var(--b-note);color:var(--b-note-fg);border-radius:10px;padding:8px 10px;font-size:13px;white-space:pre-wrap;margin-bottom:6px}
.lcx-notes .n small{display:flex;justify-content:space-between;opacity:.7;margin-top:4px}
.lcx-notes .n button{background:none;border:0;color:inherit;cursor:pointer}
.lcx-muted{color:var(--fg-faint);font-size:13px}
.lcx-addr{font-size:13px;padding:6px 0;border-top:1px dashed var(--line)}
.lcx-addr:first-of-type{border-top:0}
.lcx-skel{height:12px;border-radius:6px;background:linear-gradient(90deg,var(--ink-3),var(--ink-2),var(--ink-3));background-size:200% 100%;animation:lcxsk 1.2s infinite;margin:6px 0}
@keyframes lcxsk{to{background-position:-200% 0}}
.lcx-toast{position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:var(--ink-3);color:var(--fg);padding:10px 16px;border-radius:12px;z-index:300;box-shadow:var(--shadow)}
.lcx-undo{position:fixed;bottom:96px;left:50%;transform:translateX(-50%);z-index:300;display:flex;gap:10px;align-items:center;background:var(--ink-3);color:var(--fg);padding:8px 12px;border-radius:12px;box-shadow:var(--shadow);font-size:14px}
/* layouts */
@media (min-width:1100px){
  #s-app.lcx-info-on{grid-template-columns:340px minmax(0,1fr) 340px!important}
  #s-app.lcx-info-on #lcx-info{display:flex}
  #lcx-info .lcx-close{display:none}
}
@media (max-width:1099px){
  #lcx-info{position:fixed;top:0;bottom:0;left:0;width:min(380px,100vw);z-index:120;box-shadow:var(--shadow);transform:translateX(-102%);transition:transform .25s ease;display:flex}
  #s-app.lcx-info-on #lcx-info{transform:none}
  #lcx-scrim{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:110;display:none}
  #s-app.lcx-info-on #lcx-scrim{display:block}
}
@media (max-width:640px){
  #lcx-info{width:100vw}
  #chat-bar .lcx-ib,#chat-bar .icon{width:34px;height:34px;font-size:15px}
  .lcx-tabs .lcx-tab{padding:4px 8px;font-size:12px}
  .lcx-tools .lcx-ib{width:34px;height:34px;font-size:16px}
  .lcx-ai .lcx-btn{padding:5px 10px;font-size:12px}
  .lcx-tools .hint{display:none}
}
@media (prefers-reduced-motion:reduce){#lcx-info,#msgs .m,.lcx-btn{transition:none}}
`;

  /* ================= STATE ================= */
  const S = { jid: null, info: null, cust: null, notes: [], qr: null, mode: 'msg', hits: [], hitI: -1, msgTimes: null, infoOpen: null };

  /* ================= BUILD ================= */
  function build() {
    document.head.appendChild(el('style', { id: 'lcx-css' }, CSS));
    const app = $('#s-app');
    // theme button in the top bar of the list
    const bar = $('#list-pane .bar');
    const tb = el('button', { class: 'icon lcx-ib', id: 'lcx-theme', type: 'button', 'aria-label': 'الثيم والألوان', title: 'الثيم' }, '🎨');
    if (bar) bar.insertBefore(tb, $('#bell') || null);
    const pop = el('div', { id: 'lcx-theme-pop', class: 'lcx-pop', role: 'menu', 'aria-label': 'اختر الثيم' });
    pop.innerHTML = Object.entries(THEMES).map(([k, t]) => `<button type="button" role="menuitemradio" class="lcx-theme-opt" data-t="${k}" aria-checked="false"><span class="lcx-sw"><i style="background:${t.sw[0]}"></i><i style="background:${t.sw[1]}"></i></span>${esc(t.name)}</button>`).join('');
    document.body.appendChild(pop);
    tb.addEventListener('click', (e) => { e.stopPropagation(); const r = tb.getBoundingClientRect(); pop.style.top = (r.bottom + 6) + 'px'; pop.classList.toggle('on'); });
    pop.addEventListener('click', (e) => { const b = e.target.closest('.lcx-theme-opt'); if (!b) return; applyTheme(b.dataset.t, true); pop.classList.remove('on'); });

    // chat header: search + info buttons
    const cb = $('#chat-bar');
    const sBtn = el('button', { class: 'icon lcx-ib', id: 'lcx-sbtn', type: 'button', 'aria-label': 'بحث في المحادثة', title: 'بحث في المحادثة', 'aria-pressed': 'false' }, '🔍');
    const iBtn = el('button', { class: 'icon lcx-ib', id: 'lcx-ibtn', type: 'button', 'aria-label': 'معلومات العميل والمحادثة', title: 'معلومات', 'aria-pressed': 'false' }, 'ℹ️');
    const eBtn = el('button', { class: 'icon lcx-ib lcx-end', id: 'lcx-end', type: 'button', 'aria-label': 'انتهت المحادثة', title: 'انتهت المحادثة: تطلع من «مستني رد» لين العميل يكتب من جديد', 'aria-pressed': 'false' }, '<span aria-hidden="true">✅</span><span class="lb"> انتهت المحادثة</span>');
    if (cb) { const ref = $('#c-mute', cb) || null; cb.insertBefore(eBtn, ref); cb.insertBefore(sBtn, ref); cb.appendChild(iBtn); }
    eBtn.addEventListener('click', () => endChat(eBtn));
    const sb = el('div', { id: 'lcx-search', role: 'search' }, '<input type="search" placeholder="دوّر في المحادثة…" aria-label="دوّر في المحادثة"><span class="n" aria-live="polite"></span><button type="button" class="lcx-ib" data-d="-1" aria-label="السابق">▲</button><button type="button" class="lcx-ib" data-d="1" aria-label="التالي">▼</button><button type="button" class="lcx-ib" data-x aria-label="إغلاق البحث">✕</button>');
    if (cb) cb.after(sb);
    sBtn.addEventListener('click', () => toggleSearch());
    sb.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-x')) toggleSearch(false); else jumpHit(Number(b.dataset.d)); });
    const sIn = $('input', sb);
    sIn.addEventListener('input', () => runSearch(true));
    sIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); jumpHit(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') toggleSearch(false); });

    // info panel
    const info = el('aside', { id: 'lcx-info', 'aria-label': 'معلومات العميل والمحادثة' });
    info.innerHTML = '<div class="ih"><b>معلومات</b><button type="button" class="lcx-ib" id="lcx-info-ref" aria-label="تحديث المعلومات" title="تحديث">↻</button><button type="button" class="lcx-ib lcx-close" id="lcx-info-x" aria-label="إغلاق">✕</button></div><div class="ib" id="lcx-info-body"></div>';
    if (app) { app.appendChild(info); app.appendChild(el('div', { id: 'lcx-scrim' })); }
    iBtn.addEventListener('click', () => setInfo(!app.classList.contains('lcx-info-on'), true));
    $('#lcx-info-x').addEventListener('click', () => setInfo(false, true));
    $('#lcx-info-ref').addEventListener('click', () => loadInfo(true));
    $('#lcx-scrim') && $('#lcx-scrim').addEventListener('click', () => setInfo(false, true));
    // the old ℹ️ in the customer strip opens the new panel
    document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#c-info')) { e.preventDefault(); e.stopImmediatePropagation(); setInfo(true, true); } }, true);

    buildComposer();

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#lcx-theme-pop') && !e.target.closest('#lcx-theme')) pop.classList.remove('on');
      if (!e.target.closest('.lcx-dd')) $$('.lcx-dd .lcx-pop').forEach((p) => p.classList.remove('on'));
      if (!e.target.closest('#lcx-slash') && !e.target.closest('#text')) hideSlash();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { pop.classList.remove('on'); $$('.lcx-pop').forEach((p) => p.classList.remove('on')); if (window.innerWidth < 1100 && app.classList.contains('lcx-info-on')) setInfo(false, true); } });
    // ctrl/cmd+F inside a chat → our search
    document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && cur()) { e.preventDefault(); toggleSearch(true); } });
  }

  function buildComposer() {
    const f = $('#composer'); if (!f) return;
    f.classList.add('lcx');
    const hint = $('.hint', f);
    const tabs = el('div', { class: 'lcx-tabs', role: 'tablist', 'aria-label': 'نوع الرسالة' },
      '<button type="button" role="tab" class="lcx-tab" data-m="msg" aria-selected="true">💬 رسالة</button><button type="button" role="tab" class="lcx-tab note" data-m="note" aria-selected="false">📝 ملاحظة داخلية</button><span class="sp"></span>');
    // keep the app's window/channel line (#window) inside the tabs row
    const win = $('#window', f); if (win) tabs.appendChild(win);
    f.insertBefore(tabs, f.firstChild);
    tabs.addEventListener('click', (e) => { const b = e.target.closest('.lcx-tab'); if (b) setMode(b.dataset.m); });

    // tools row: ⚡ 😊 📎 🎤 + the app's 📋 ready replies button
    const tools = el('div', { class: 'lcx-tools' });
    tools.innerHTML = '<button type="button" class="lcx-ib" id="lcx-slash-btn" aria-label="ردود سريعة (اكتب /)" title="ردود سريعة — أو اكتب /">⚡</button>'
      + '<span class="lcx-dd"><button type="button" class="lcx-ib" id="lcx-emo-btn" aria-label="إيموجي" title="إيموجي" aria-haspopup="true">😊</button><div class="lcx-pop" id="lcx-emoji" role="menu"></div></span>'
      + '<button type="button" class="lcx-ib" id="lcx-att-btn" aria-label="إرسال مرفق" title="مرفق">📎</button>'
      + '<button type="button" class="lcx-ib" id="lcx-mic-btn" aria-label="تسجيل فويس" title="فويس">🎤</button>'
      + '<span class="hint">اكتب / للردود السريعة</span>';
    const qr = $('#qr', f); if (qr) tools.insertBefore(qr, $('.hint', tools));
    const row = $('.row', f);

    // AI bar
    const ai = el('div', { class: 'lcx-ai', role: 'toolbar', 'aria-label': 'أدوات الذكاء الاصطناعي' });
    const sug = $('#suggest', f); if (sug) ai.appendChild(sug);
    ai.insertAdjacentHTML('beforeend', '<button type="button" class="lcx-btn" id="lcx-sum-btn">📝 لخّص المحادثة</button>'
      + '<span class="lcx-dd"><button type="button" class="lcx-btn" id="lcx-tone-btn" aria-haspopup="true">🎭 غيّر الأسلوب ▾</button><div class="lcx-pop" role="menu">'
      + '<button type="button" data-rw="plural">👥 بصيغة الجمع (احنا)</button><button type="button" data-rw="friendly">😊 أودّ</button><button type="button" data-rw="formal">🎩 رسمي</button><button type="button" data-rw="shorter">✂️ أقصر</button></div></span>'
      + '<span class="lcx-dd"><button type="button" class="lcx-btn" id="lcx-act-btn" aria-haspopup="true">🤖 إجراءات ▾</button><div class="lcx-pop" role="menu">'
      + '<button type="button" data-rw="en">🇬🇧 ترجم للإنجليزي</button><button type="button" data-rw="ar">🇰🇼 ترجم للعربي</button><button type="button" data-rw="fix">✔️ صحّح الإملاء</button></div></span>');
    tools.appendChild(el('span', { class: 'lcx-sep' })); tools.appendChild(ai);
    if (row) row.after(tools); else f.appendChild(tools);
    // the old hint row is now empty → hide it
    if (hint && !hint.querySelector('button') && !(hint.textContent || '').trim()) hint.style.display = 'none';

    // summary card above the composer
    f.before(el('div', { id: 'lcx-sum', role: 'region', 'aria-label': 'ملخص المحادثة' }));
    // slash popup
    f.style.position = f.style.position || 'relative';
    f.appendChild(el('div', { id: 'lcx-slash', class: 'lcx-pop', role: 'listbox', 'aria-label': 'ردود سريعة' }));

    const EMO = '😊 🙏 👍 ❤️ 🌿 🔥 💪 😂 🤍 ✅ ⭐ 🎉 🙌 👌 😍 🥗 🍗 🥩 🐟 🥑 🍳 ☕ 🚚 📍 ⏰ 📅 💳 🎁 📞 ⚠️ ❌ 🤝'.split(' ');
    const ep = $('#lcx-emoji'); ep.innerHTML = EMO.map((x) => `<button type="button" role="menuitem" aria-label="${x}">${x}</button>`).join('');
    $('#lcx-emo-btn').addEventListener('click', (e) => { e.stopPropagation(); togglePop($('#lcx-emo-btn'), ep); });
    ep.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; insertText(b.textContent); ep.classList.remove('on'); });
    $('#lcx-att-btn').addEventListener('click', () => { const a = $('#att'); a && a.click(); });
    $('#lcx-mic-btn').addEventListener('click', () => { const a = $('#att'); if (!a) return; a.click(); setTimeout(() => { const v = $$('#att-sheet .att-menu button').find((b) => /فويس/.test(b.textContent)); v ? v.click() : null; }, 120); });
    $('#lcx-slash-btn').addEventListener('click', () => { const t = $('#text'); if (!t) return; if (!t.value.startsWith('/')) { t.value = '/' + t.value; } t.focus(); fire(t); showSlash(); });
    $$('.lcx-dd > .lcx-btn', ai).forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); togglePop(b, b.nextElementSibling); }));
    ai.addEventListener('click', (e) => { const b = e.target.closest('[data-rw]'); if (b) { b.closest('.lcx-pop').classList.remove('on'); rewrite(b.dataset.rw); } });
    $('#lcx-sum-btn').addEventListener('click', summarize);

    // hide the old row's 📎 (#att) — the tools row has one now; keep the element (attach.js uses it)
    const att = $('#att'); if (att) att.style.display = 'none';

    // ---- note mode: intercept send (capture, before the app's own handlers) ----
    const isNote = () => S.mode === 'note';
    window.addEventListener('submit', (e) => { if (e.target && e.target.id === 'composer' && isNote()) { e.preventDefault(); e.stopImmediatePropagation(); saveNote(); } }, true);
    window.addEventListener('click', (e) => { if (isNote() && e.target.closest && e.target.closest('#send')) { e.preventDefault(); e.stopImmediatePropagation(); saveNote(); } }, true);
    window.addEventListener('keydown', (e) => {
      if (!e.target || e.target.id !== 'text') return;
      if (slashOpen()) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); moveSlash(e.key === 'ArrowDown' ? 1 : -1); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); e.stopImmediatePropagation(); pickSlash(); return; }
        if (e.key === 'Escape') { e.preventDefault(); hideSlash(); return; }
      }
      if (isNote() && e.key === 'Enter' && !e.shiftKey && !e.isComposing && window.innerWidth >= 700) { e.preventDefault(); e.stopImmediatePropagation(); saveNote(); }
    }, true);
    document.addEventListener('input', (e) => { if (e.target && e.target.id === 'text') { const v = e.target.value; if (/^\/[^\n]*$/.test(v)) showSlash(); else hideSlash(); } });
  }

  function togglePop(btn, p) {
    const was = p.classList.contains('on'); $$('.lcx-dd .lcx-pop').forEach((x) => x.classList.remove('on')); if (was) return;
    p.classList.add('on'); const r = btn.getBoundingClientRect(); const w = p.offsetWidth;
    p.style.bottom = (window.innerHeight - r.top + 6) + 'px'; p.style.top = 'auto';
    p.style.left = Math.max(6, Math.min(window.innerWidth - w - 6, r.right - w)) + 'px'; p.style.right = 'auto';
  }
  function fire(t) { t.dispatchEvent(new Event('input', { bubbles: true })); }
  function insertText(s) { const t = $('#text'); if (!t) return; const a = t.selectionStart ?? t.value.length, b = t.selectionEnd ?? t.value.length; t.value = t.value.slice(0, a) + s + t.value.slice(b); t.focus(); t.selectionStart = t.selectionEnd = a + s.length; fire(t); }
  function setMode(m) {
    S.mode = m; const f = $('#composer');
    $$('.lcx-tab').forEach((b) => b.setAttribute('aria-selected', b.dataset.m === m ? 'true' : 'false'));
    f.classList.toggle('lcx-note-mode', m === 'note');
    const t = $('#text'); if (t) { if (!t.dataset.ph) t.dataset.ph = t.placeholder || ''; t.placeholder = m === 'note' ? 'ملاحظة داخلية للفريق — ما توصل للعميل' : t.dataset.ph; t.focus(); }
    const s = $('#send'); if (s) s.setAttribute('aria-label', m === 'note' ? 'حفظ الملاحظة' : 'إرسال');
  }

  /* ================= quick replies "/" ================= */
  async function qrList() { if (S.qr) return S.qr; try { S.qr = (await mute({ action: 'qr_list' })).replies || []; } catch (e) { S.qr = []; } setTimeout(() => { S.qr = null; }, 5 * 60e3); return S.qr; }
  const slashOpen = () => $('#lcx-slash') && $('#lcx-slash').classList.contains('on');
  function hideSlash() { const p = $('#lcx-slash'); p && p.classList.remove('on'); }
  async function showSlash() {
    const t = $('#text'); const p = $('#lcx-slash'); if (!t || !p) return;
    const q = t.value.replace(/^\//, '').trim().toLowerCase();
    const list = await qrList();
    const hits = list.filter((r) => !q || (r.title + ' ' + r.body).toLowerCase().includes(q)).slice(0, 30);
    p.innerHTML = hits.length ? hits.map((r, i) => `<button type="button" role="option" data-id="${r.id}" class="${i === 0 ? 'sel' : ''}"><div class="t">${esc(r.title)}</div><div class="b">${esc(r.body)}</div></button>`).join('') : '<div class="empty">ما فيه رد سريع بهالكلمة</div>';
    p.classList.add('on');
    $$('button', p).forEach((b) => b.addEventListener('mousedown', (e) => { e.preventDefault(); $$('button', p).forEach((x) => x.classList.remove('sel')); b.classList.add('sel'); pickSlash(); }));
  }
  function moveSlash(d) { const bs = $$('#lcx-slash button'); if (!bs.length) return; let i = bs.findIndex((b) => b.classList.contains('sel')); bs[i] && bs[i].classList.remove('sel'); i = (i + d + bs.length) % bs.length; bs[i].classList.add('sel'); bs[i].scrollIntoView({ block: 'nearest' }); }
  function pickSlash() {
    const b = $('#lcx-slash button.sel'); if (!b) return hideSlash();
    const r = (S.qr || []).find((x) => String(x.id) === b.dataset.id); hideSlash(); if (!r) return;
    const t = $('#text'); t.value = r.body; t.focus(); t.selectionStart = t.selectionEnd = t.value.length; fire(t);
    mute({ action: 'qr_use', id: r.id }).catch(() => {});
  }

  /* ================= AI ================= */
  async function busy(btn, fn) { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast('⚠️ ' + e.message); } finally { if (btn) btn.disabled = false; } }
  async function rewrite(mode) {
    const t = $('#text'); if (!t || !t.value.trim()) return toast('اكتب الرد في الخانة أول');
    const before = t.value; const btn = mode === 'en' || mode === 'ar' || mode === 'fix' ? $('#lcx-act-btn') : $('#lcx-tone-btn');
    const lbl = btn.textContent; btn.textContent = '⏳ لحظة…';
    await busy(btn, async () => {
      const j = await mute({ action: 'rewrite', mode, text: before });
      if (!j.text) throw new Error('ما رجع نص');
      t.value = j.text; fire(t); t.focus();
      const u = el('div', { class: 'lcx-undo', role: 'status' }, 'تم تعديل المسودة (ما انرسلت) <button type="button" class="lcx-btn">↩️ تراجع</button>');
      document.body.appendChild(u); const tm = setTimeout(() => u.remove(), 7000);
      $('button', u).addEventListener('click', () => { t.value = before; fire(t); u.remove(); clearTimeout(tm); });
    });
    btn.textContent = lbl;
  }
  async function summarize() {
    const c = cur(); if (!c) return; const box = $('#lcx-sum'); const btn = $('#lcx-sum-btn');
    box.innerHTML = '<div class="lcx-skel"></div><div class="lcx-skel" style="width:70%"></div>'; box.classList.add('on');
    await busy(btn, async () => {
      const j = await mute({ action: 'summarize', jid: c.jid });
      box.innerHTML = `<button type="button" class="lcx-ib x" aria-label="إغلاق الملخص">✕</button><h4>📝 ملخص المحادثة</h4><div>${esc(j.summary)}</div>`
        + (j.wants ? `<h4 style="margin-top:8px">🎯 العميل يبي</h4><div>${esc(j.wants)}</div>` : '')
        + (j.open && j.open.length ? `<h4 style="margin-top:8px">⏳ أمور مفتوحة</h4><ul>${j.open.map((x) => '<li>' + esc(x) + '</li>').join('')}</ul>` : '')
        + (j.next ? `<h4 style="margin-top:8px">👉 الخطوة الجاية</h4><div>${esc(j.next)}</div>` : '');
      $('.x', box).addEventListener('click', () => box.classList.remove('on'));
    });
    if (!box.querySelector('h4')) box.classList.remove('on');
  }

  /* ================= notes ================= */
  async function saveNote() {
    const c = cur(); const t = $('#text'); if (!c || !t) return; const body = t.value.trim(); if (!body) return toast('اكتب الملاحظة');
    const s = $('#send'); if (s) s.disabled = true;
    try {
      const j = await mute({ action: 'note_add', jid: c.jid, body });
      S.notes.unshift({ id: j.id, at: j.at || new Date().toISOString(), body, by: 'انت', mine: true });
      t.value = ''; fire(t); toast('📝 انحفظت الملاحظة (للفريق بس)');
      renderNotes(); loadInfo(true);
    } catch (e) { toast('⚠️ ' + e.message); } finally { if (s) s.disabled = false; }
  }
  async function delNote(id) {
    if (!confirm('تمسح الملاحظة؟')) return;
    try { await mute({ action: 'note_del', id }); S.notes = S.notes.filter((n) => n.id !== id); renderNotes(); loadInfo(true); } catch (e) { toast('⚠️ ' + e.message); }
  }
  // times of the app's message bubbles, in order (one call per chat open, only when the chat has notes)
  async function loadMsgTimes() {
    const c = cur(); if (!c) return;
    try { S.msgTimes = window.LCX && LCX.times ? LCX.times() : null; } catch (e) { S.msgTimes = null; }
  }
  let guard = false;
  function renderNotes() {
    const box = $('#msgs'); if (!box) return;
    guard = true;
    $$('.lcx-note', box).forEach((n) => n.remove());
    if (S.notes.length) {
      const ms = $$('.m', box).filter((m) => !m.classList.contains('lcx-note'));
      const lt = window.LCX && LCX.times ? LCX.times() : S.msgTimes; const times = lt && lt.length === ms.length ? lt : null;
      if (!times && Date.now() - (S.mtAt || 0) > 20000) { S.mtAt = Date.now(); loadMsgTimes().then(() => { if (S.msgTimes && S.msgTimes.length === $$('.m', box).filter((m) => !m.classList.contains('lcx-note')).length) renderNotes(); }); }
      const notes = [...S.notes].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      for (const n of notes) {
        const d = el('div', { class: 'm lcx-note', role: 'note', 'aria-label': 'ملاحظة داخلية' });
        d.innerHTML = `${esc(n.body)}<small><span>📝 ملاحظة داخلية · ${esc(n.by)} · ${esc(fmtDate(n.at, true))}</span>${n.mine ? `<button type="button" aria-label="مسح الملاحظة" data-del="${n.id}">🗑️</button>` : ''}</small>`;
        const t = Date.parse(n.at); let after = null;
        if (times) { for (let i = 0; i < ms.length; i++) if (times[i] <= t) after = ms[i]; }
        if (times && after) after.after(d); else if (times && !after && ms[0]) ms[0].before(d); else box.appendChild(d);
      }
      $$('[data-del]', box).forEach((b) => b.addEventListener('click', () => delNote(Number(b.dataset.del))));
    }
    if (S.q) runSearch(false);
    guard = false;
  }

  /* ================= search ================= */
  function toggleSearch(on) {
    const sb = $('#lcx-search'); on = on == null ? !sb.classList.contains('on') : on;
    sb.classList.toggle('on', on); $('#lcx-sbtn').setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) $('input', sb).focus(); else { $('input', sb).value = ''; S.q = ''; clearHits(); $('.n', sb).textContent = ''; }
  }
  function clearHits() { guard = true; $$('#msgs mark.lcx-hit').forEach((m) => { const p = m.parentNode; p.replaceChild(document.createTextNode(m.textContent), m); p.normalize(); }); guard = false; S.hits = []; }
  function runSearch(jump) {
    const q = ($('#lcx-search input') || {}).value || ''; S.q = q.trim(); clearHits();
    if (S.q.length < 2) { $('#lcx-search .n').textContent = ''; return; }
    guard = true;
    const ql = S.q.toLowerCase();
    for (const m of $$('#msgs .m')) {
      const w = document.createTreeWalker(m, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentNode.closest('small,button,mark') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
      for (const n of nodes) {
        let txt = n.nodeValue, idx = txt.toLowerCase().indexOf(ql); if (idx < 0) continue;
        const frag = document.createDocumentFragment(); let last = 0;
        while (idx >= 0) { frag.appendChild(document.createTextNode(txt.slice(last, idx))); const mk = el('mark', { class: 'lcx-hit' }); mk.textContent = txt.slice(idx, idx + S.q.length); frag.appendChild(mk); S.hits.push(mk); last = idx + S.q.length; idx = txt.toLowerCase().indexOf(ql, last); }
        frag.appendChild(document.createTextNode(txt.slice(last))); n.parentNode.replaceChild(frag, n);
      }
    }
    guard = false;
    if (jump) S.hitI = S.hits.length - 1;
    S.hitI = Math.min(S.hitI, S.hits.length - 1);
    $('#lcx-search .n').textContent = S.hits.length ? (S.hitI + 1) + '/' + S.hits.length : 'ما فيه';
    if (jump) jumpHit(0);
  }
  function jumpHit(d) {
    if (!S.hits.length) return; S.hitI = (S.hitI + d + S.hits.length) % S.hits.length;
    S.hits.forEach((h, i) => h.classList.toggle('cur', i === S.hitI)); S.hits[S.hitI].scrollIntoView({ block: 'center', behavior: 'smooth' });
    $('#lcx-search .n').textContent = (S.hitI + 1) + '/' + S.hits.length;
  }

  /* ================= info panel ================= */
  function setInfo(on, user) {
    const app = $('#s-app'); if (!app) return; on = !!on && !!cur();
    app.classList.toggle('lcx-info-on', on); $('#lcx-ibtn') && $('#lcx-ibtn').setAttribute('aria-pressed', on ? 'true' : 'false');
    if (user && window.innerWidth >= 1100) { S.infoOpen = on; try { localStorage.setItem('lcx-info-open', on ? '1' : '0'); } catch (e) {} }
    if (on) loadInfo(false);
  }
  let infoSeq = 0;
  async function loadInfo(force) {
    const c = cur(); if (!c) return; const body = $('#lcx-info-body'); if (!body) return;
    if (!$('#s-app').classList.contains('lcx-info-on')) return;   // v3: only while the panel is open
    if (!force && S.info && S.info.jid === c.jid && S.cust && S.cust.jid === c.jid) return renderInfo();
    const seq = ++infoSeq;
    if (!S.info || S.info.jid !== c.jid) body.innerHTML = '<div class="lcx-card"><div class="lcx-skel"></div><div class="lcx-skel" style="width:60%"></div><div class="lcx-skel" style="width:80%"></div></div>';
    const [a, b] = await Promise.allSettled([mute({ action: 'chat_info', jid: c.jid }), c.channel === 'wa' ? mute({ action: 'cust_detail', jid: c.jid }) : Promise.resolve({ known: false, ig: true })]);
    if (seq !== infoSeq) return;
    S.info = a.status === 'fulfilled' ? { ...a.value, jid: c.jid } : { jid: c.jid, error: a.reason && a.reason.message };
    S.cust = b.status === 'fulfilled' ? { ...b.value, jid: c.jid } : { jid: c.jid, error: b.reason && b.reason.message };
    if (S.info.notes) { S.notes = S.info.notes; if (S.notes.length && !S.msgTimes) await loadMsgTimes(); renderNotes(); }
    renderInfo();
  }
  const KIND_ICO = { bot: '🤖', team: '👤', note: '📝', finding: '🚩', log: '⚙️' };
  const LOG_AR = { 'end chat': '✅ أنهى المحادثة', 'reopen chat': '↩️ رجّع فتح المحادثة', 'mute chat': 'سكّت البوت', 'unmute chat': 'رجّع البوت', 'internal note': 'أضاف ملاحظة داخلية', 'internal note delete': 'مسح ملاحظة داخلية', reply_media: 'أرسل مرفق' };
  function renderInfo() {
    const body = $('#lcx-info-body'); const c = cur(); if (!body || !c) return;
    const I = S.info || {}, C = S.cust || {}, st = I.stats || {};
    const name = (C.known && C.name) || c.name || '';
    const phone = c.channel === 'wa' ? '+' + String(c.jid).split('@')[0] : '';
    const init = (name.replace(/^\+/, '').trim()[0] || '؟').toUpperCase();
    let crm = '';
    if (C.ig) crm = '<span class="lcx-pill">إنستجرام</span>';
    else if (C.known) crm = `<span class="lcx-pill ok">عميل · ${C.subs || 0} اشتراك</span>`;
    else if (C.error) crm = `<span class="lcx-pill bad">${esc(C.error)}</span>`;
    else crm = '<span class="lcx-pill warn">عميل جديد</span>';
    const cur1 = C.current && C.current.id ? C.current : null;
    let h = `<div class="lcx-card lcx-prof"><div class="lcx-av" aria-hidden="true">${esc(init)}<span class="chb ${c.channel === 'ig' ? 'ig' : 'wa'}">${c.channel === 'ig' ? 'IG' : 'W'}</span></div>`
      + `<div class="nm">${esc(name)}</div>${phone ? `<div class="ph">${esc(phone)}</div>` : ''}<div>${crm}</div></div>`;
    h += `<div class="lcx-card"><h3>القناة</h3><div>${c.channel === 'ig' ? '📸 إنستجرام (رسائل مباشرة)' : '🟢 واتساب عبر ربط · لوكارب'}${c.channel === 'ig' && c.ig_left_min != null ? `<div class="lcx-muted">باقي على نافذة الـ24 ساعة: ${Math.floor(c.ig_left_min / 60)} س ${c.ig_left_min % 60} د</div>` : ''}</div></div>`;
    h += `<div class="lcx-card"><h3>المحادثة</h3><dl class="lcx-kv">`
      + `<dt>أول رسالة</dt><dd>${esc(fmtDate(st.first_at))}</dd>`
      + `<dt>آخر رسالة من العميل</dt><dd title="${esc(fmtDate(st.last_customer_at, true))}">${esc(rel(st.last_customer_at))}</dd>`
      + `<dt>آخر رد من الفريق</dt><dd title="${esc(fmtDate(st.last_team_at, true))}">${esc(rel(st.last_team_at))}${st.last_team_by ? '<br><span class="lcx-muted">' + esc(st.last_team_by) + '</span>' : ''}</dd>`
      + `<dt>آخر رد للبوت</dt><dd>${esc(rel(st.last_bot_at))}</dd>`
      + `<dt>مجموع الرسائل</dt><dd>${st.total ?? '—'}${st.from_customer != null ? ' <span class="lcx-muted">(' + st.from_customer + ' من العميل)</span>' : ''}</dd></dl>`
      + (I.error ? `<div class="lcx-muted">⚠️ ${esc(I.error)}</div>` : '') + '</div>';
    if (C.known) {
      const subLine = (s) => s ? `${esc(s.plan || '')}${s.duration ? ' · ' + esc(s.duration) : ''}<br><span class="lcx-muted">${esc(s.start_date || '')} ← ${esc(s.end_date || '')} · ${esc(s.status || '')}${s.paid != null ? ' · ' + s.paid + ' د.ك' : ''}${s.discount ? ' · خصم ' + s.discount : ''}${s.promo ? ' · عرض' : ''}</span>` : '—';
      h += `<div class="lcx-card"><h3>بيانات العميل</h3><dl class="lcx-kv">`
        + `<dt>الاسم</dt><dd>${esc(C.name || '—')}</dd>`
        + `<dt>الأرقام</dt><dd dir="ltr">${(C.phones || []).map(esc).join('<br>') || '—'}</dd>`
        + `<dt>عميل من</dt><dd>${esc(fmtDate(C.since))}</dd>`
        + `<dt>الاشتراكات</dt><dd>${C.subs || 0}</dd>`
        + `<dt>خصم قبل</dt><dd>${C.discounted_subs ? C.discounted_subs + ' مرة' : 'لا'}</dd>`
        + `<dt>الاشتراك الحالي</dt><dd>${cur1 ? subLine(cur1) : '<span class="lcx-muted">ما فيه</span>'}</dd>`
        + `<dt>آخر اشتراك</dt><dd>${subLine(C.last)}</dd></dl>`;
      if ((C.unpaid || []).length) h += `<div style="margin-top:8px"><span class="lcx-pill bad">روابط دفع ما انْدفعت</span>${C.unpaid.map((u) => `<div class="lcx-muted" style="margin-top:4px">${esc(u.ref)} · ${u.total} د.ك · ${u.links} رابط · ${esc(fmtDate(u.created_at))}</div>`).join('')}</div>`;
      if ((C.issues || []).length) h += `<div style="margin-top:8px"><span class="lcx-pill warn">شكاوى مفتوحة</span>${C.issues.map((i) => `<div class="lcx-muted" style="margin-top:4px">${esc(i.kind || '')} · ${esc(i.status || '')} · ${esc(i.day || '')}<br>${esc(i.description || '')}</div>`).join('')}</div>`;
      if ((C.findings || []).length) h += `<div style="margin-top:8px"><span class="lcx-pill warn">ملاحظات المراقب</span>${C.findings.map((f) => `<div class="lcx-muted" style="margin-top:4px">${f.level === 'red' ? '🔴' : '🟠'} ${esc(f.category || '')}: ${esc(f.summary || '')}</div>`).join('')}</div>`;
      if ((C.addresses || []).length) h += `<details class="lcx-sec" style="margin-top:10px"><summary>العناوين (${C.addresses.length})</summary><div>${C.addresses.map((a) => `<div class="lcx-addr">${a.default ? '⭐ ' : ''}${esc([a.area, a.block && 'ق ' + a.block, a.street && 'ش ' + a.street, a.avenue && 'ج ' + a.avenue, a.house && 'م ' + a.house, a.floor && 'د ' + a.floor, a.flat && 'شقة ' + a.flat].filter(Boolean).join(' · '))}${a.note ? '<br><span class="lcx-muted">' + esc(a.note) + '</span>' : ''}</div>`).join('')}</div></details>`;
      h += '</div>';
    }
    // notes
    h += `<details class="lcx-sec" open><summary>📝 ملاحظات داخلية (${S.notes.length})</summary><div class="lcx-notes">${S.notes.length ? S.notes.map((n) => `<div class="n">${esc(n.body)}<small><span>${esc(n.by)} · ${esc(rel(n.at))}</span>${n.mine ? `<button type="button" data-ndel="${n.id}" aria-label="مسح">🗑️</button>` : ''}</small></div>`).join('') : '<div class="lcx-muted">ما فيه. اختار تبويب "ملاحظة داخلية" تحت عشان تضيف.</div>'}</div></details>`;
    // activity
    let nMsg = 0; const act = (I.activity || []).filter((a) => !(a.kind === 'log' && a.text === 'reply')).filter((a) => !(a.kind === 'bot' || a.kind === 'team') || ++nMsg <= 10);
    h += `<details class="lcx-sec"><summary>النشاط (${act.length})</summary><div><ul class="lcx-act">${act.length ? act.map((a) => `<li><span aria-hidden="true">${KIND_ICO[a.kind] || '•'}</span><div><span class="w">${esc(a.who)}</span> ${esc(a.kind === 'log' ? (LOG_AR[a.text] || a.text) : a.text)}<div class="tm">${esc(rel(a.at))}</div></div></li>`).join('') : '<li class="lcx-muted">ما فيه نشاط</li>'}</ul></div></details>`;
    // media
    const md = I.media || [];
    h += `<details class="lcx-sec"><summary>الميديا والملفات (${md.length})</summary><div>${md.length ? '<div class="lcx-media">' + md.map((m) => {
      const k = (m.mime + ' ' + m.kind).toLowerCase(); const isImg = /image/.test(k), isVid = /video/.test(k), isAud = /audio|ptt/.test(k);
      const lab = m.name || (isAud ? 'فويس' : isVid ? 'فيديو' : isImg ? 'صورة' : 'ملف');
      const href = /^https:\/\//.test(m.url) ? m.url : '#';
      return `<a href="${esc(href)}" target="_blank" rel="noopener" title="${esc(lab + ' · ' + fmtDate(m.at, true) + (m.ai_text ? '\n' + m.ai_text : ''))}" aria-label="${esc(lab)}">${isImg ? `<img src="${esc(href)}" alt="" loading="lazy">` : (isVid ? '🎥' : isAud ? '🎤' : '📄')}<small>${m.from_me ? '↗ ' : '↙ '}${esc(lab)}</small></a>`;
    }).join('') + '</div>' : '<div class="lcx-muted">ما فيه مرفقات</div>'}</div></details>`;
    body.innerHTML = h;
    $$('[data-ndel]', body).forEach((b) => b.addEventListener('click', () => delNote(Number(b.dataset.ndel))));
  }

  /* ================= v2: ✅ انتهت المحادثة (end chat) ================= */
  // ended = staff pressed it after the customer's last message (the server says closed:'ended'); a new customer message re-opens it by itself
  const isEnded = (c) => !!(c && (c.ended === true || c.closed === 'ended'));
  function updEnd() {
    const b = $('#lcx-end'); if (!b) return; const c = cur();
    b.hidden = !c; if (!c) return;
    const on = isEnded(c);
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('on', on);
    const lb = $('.lb', b); if (lb) lb.textContent = on ? ' انتهت · افتحها' : ' انتهت المحادثة';
    b.title = on ? ('انتهت' + (c.ended_by ? ' (' + c.ended_by + ')' : '') + '. اضغط عشان ترجع تفتحها') : 'انتهت المحادثة: تطلع من «مستني رد» لين العميل يكتب من جديد';
  }
  async function endChat(btn) {
    const c = cur(); if (!c) return;
    const on = !isEnded(c);
    await busy(btn, async () => {
      const j = await mute({ action: 'end_chat', jid: c.jid, on });
      c.ended_at = j.ended_at; c.ended_by = j.ended_by;
      if (on) { c.ended = true; c.closed = 'ended'; c.waiting = false; if (c.preview_from === 'customer') c.preview_from = 'customer_done'; }
      else { c.ended = false; c.closed = null; }
      updEnd();
      toast(on ? '✅ انتهت المحادثة، طلعت من «مستني رد»' : '↩️ رجعت المحادثة مفتوحة');
      try { if (window.LCX && LCX.reload) await LCX.reload(); } catch (e) {}
      updEnd(); loadInfo(true);
    });
  }

  /* ================= chat change watcher ================= */
  function onChat() {
    const c = cur(); const jid = c ? c.jid : null;
    if (jid === S.jid) return;
    S.jid = jid; S.notes = (jid && window.LCX && LCX.notes && LCX.notes(jid)) || []; S.notesSig = null; S.msgTimes = null; S.info = null; S.cust = null;
    $('#lcx-sum') && $('#lcx-sum').classList.remove('on');
    if ($('#lcx-search') && $('#lcx-search').classList.contains('on')) toggleSearch(false);
    if (S.mode === 'note') setMode('msg');
    const app = $('#s-app');
    if (!c) { app && app.classList.remove('lcx-info-on'); return; }
    const want = window.innerWidth >= 1100 && (S.infoOpen ?? (localStorage.getItem('lcx-info-open') !== '0'));
    if (want) setInfo(true); else app.classList.remove('lcx-info-on');
    if (S.notes.length) renderNotes();
  }

  function init() {
    if (!$('#s-app') || !$('#chat-pane') || !$('#composer') || !window.LCX) return false;
    build();
    // theme: local first (instant), then the server copy
    let t = null; try { t = localStorage.getItem(THEME_KEY()); } catch (e) {}
    applyTheme(t || 'locarb', false);
    mute({ action: 'prefs_get' }).then((j) => { const st = j.prefs && j.prefs.theme; if (st && THEMES[st] && st !== t) { applyTheme(st, false); try { localStorage.setItem(THEME_KEY(), st); } catch (e) {} } }).catch(() => {});
    // re-apply notes/search after the app re-renders the messages
    const box = $('#msgs');
    if (box) new MutationObserver(() => { if (guard) return; if (S.notes.length && !$('.lcx-note', box)) renderNotes(); else if (S.q && !$('mark.lcx-hit', box)) runSearch(false); }).observe(box, { childList: true });
    setInterval(onChat, 400); onChat();
    // v3: internal notes arrive with every chat load (messages_fast)
    document.addEventListener('lcx-notes', (e) => {
      const c = cur(); if (!c || !e.detail || e.detail.jid !== c.jid || S.jid !== c.jid) return;
      const ns = e.detail.notes || []; const sig = ns.map((n) => n.id).join(',');
      if (sig === S.notesSig) return; S.notesSig = sig; S.notes = ns; renderNotes();
      if ($('#s-app').classList.contains('lcx-info-on') && S.info) renderInfo();
    });
    setInterval(updEnd, 700); updEnd();
    window.addEventListener('resize', () => { if (window.innerWidth >= 1100 && cur() && (S.infoOpen ?? true) && !$('#s-app').classList.contains('lcx-info-on')) setInfo(true); });
    return true;
  }
  window.LCXUX = { version: 3, applyTheme, reload: () => loadInfo(true) };
  (function wait(n) { if (init()) return; if (n > 200) return; setTimeout(() => wait(n + 1), 150); })(0);
})();

// LoCarb inbox extras (Badr 24/11/2026): 📌 pin chats to the top (for the whole team) + 👥 team chat inside the inbox app.
// Separate from the main inbox function; the inbox page loads the card script with <script src=".../inbox-extras?js=1">.
// Same login as the inbox: HR (portal) session token; owners or staff with the "inbox" app.
// POST {action:'pins'} · {action:'pin', chat_id, name, on} · {action:'team', after} · {action:'team_send', body, ref_chat_id, ref_name}
// Badr 14/12/2026 fix: with 2+ pinned chats, applyPins moved them on every call even when already in place; each move woke the
// list observer, which called applyPins again: an endless loop that froze the whole inbox page (reply box included).
// Now it moves them only when the top of the list is not already the pinned chats in order.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const HR_URL = 'https://kuvccaqlyyskuvwoykbs.supabase.co';
const HR_KEY = 'sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_';
const ORIGINS = ['https://locarbkw.com', 'https://www.locarbkw.com'];
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

function cors(req: Request) {
  const o = req.headers.get('Origin') || '';
  return { 'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'Vary': 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
}
async function whoIs(tok: string) {
  const r = await fetch(HR_URL + '/rest/v1/rpc/my_portal', { method: 'POST', headers: { apikey: HR_KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) return null;
  const me = await r.json().catch(() => null);
  return me && (me.is_owner === true || (me.allowed === true && (me.apps || []).some((a: any) => a?.key === 'inbox'))) ? me : null;
}

const JS = `(function () {
  var API = 'https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/inbox-extras';
  var sb = window.supabase.createClient('${HR_URL}', '${HR_KEY}', { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var PINS = {}, TEAM = [], LAST = 0, OPEN = false, SEEN = 0;
  try { SEEN = Number(localStorage.getItem('lcx-team-seen') || 0); } catch (e) {}
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  async function call(body) {
    var s = (await sb.auth.getSession()).data.session; if (!s) return null;
    var r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify(body) });
    var j = await r.json().catch(function () { return null; }); return j && !j.error ? j : null;
  }
  var css = document.createElement('style');
  css.textContent = '.lcx-pin{font-size:.8em;margin-inline-start:4px}' +
    '#lcx-pinbtn{min-width:36px;height:36px;border-radius:10px;border:1px solid rgba(127,127,127,.3);background:transparent;font-size:1rem;cursor:pointer}' +
    '#lcx-pinbtn[aria-pressed="true"]{background:#FF7700;color:#fff;border-color:#FF7700}' +
    '#lcx-teambtn{position:fixed;inset-inline-start:14px;bottom:max(84px,calc(env(safe-area-inset-bottom) + 70px));z-index:60;border:0;border-radius:999px;padding:10px 14px;background:#16190F;color:#fff;font:inherit;font-weight:700;box-shadow:0 6px 18px rgba(0,0,0,.25);cursor:pointer}' +
    '#lcx-teambtn .d{display:inline-block;min-width:18px;height:18px;border-radius:9px;background:#FF3B30;color:#fff;font-size:.72rem;line-height:18px;text-align:center;margin-inline-start:6px;padding:0 4px}' +
    '#lcx-team{position:fixed;inset:0;z-index:70;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}' +
    '#lcx-team .p{background:#fff;color:#16190F;width:100%;max-width:520px;height:min(82vh,720px);border-radius:18px 18px 0 0;display:flex;flex-direction:column;overflow:hidden}' +
    '#lcx-team .h{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;border-bottom:1px solid #eee;font-weight:700}' +
    '#lcx-team .m{flex:1;overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px;background:#F4F6EE}' +
    '#lcx-team .b{background:#fff;border-radius:12px;padding:8px 10px;max-width:88%;box-shadow:0 1px 2px rgba(0,0,0,.06)}' +
    '#lcx-team .b.me{align-self:flex-end;background:#FFE9D6}' +
    '#lcx-team .b small{display:block;color:#5C6352;font-size:.72rem}' +
    '#lcx-team .b p{margin:2px 0 0;white-space:pre-wrap;overflow-wrap:anywhere}' +
    '#lcx-team .ref{display:inline-block;margin-top:4px;font-size:.78rem;border:1px solid #FF7700;color:#E86A00;border-radius:999px;padding:2px 8px;background:#fff;cursor:pointer}' +
    '#lcx-team form{display:grid;gap:6px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:1px solid #eee}' +
    '#lcx-team textarea{width:100%;min-height:44px;max-height:120px;border-radius:12px;border:1px solid #ddd;padding:8px 10px;font:inherit;resize:vertical;background:#fff !important;color:#16190F !important;-webkit-text-fill-color:#16190F;caret-color:#FF7700}' +
    '#lcx-team textarea::placeholder{color:#8a8f80;-webkit-text-fill-color:#8a8f80}#lcx-team{color-scheme:light}#lcx-team .m>p{align-self:stretch}' +
    '#lcx-team .row{display:flex;gap:8px;align-items:center;justify-content:space-between;font-size:.82rem}' +
    '#lcx-team button.s{background:#FF7700;color:#fff;border:0;border-radius:12px;padding:9px 16px;font:inherit;font-weight:700;cursor:pointer}';
  document.head.appendChild(css);

  function curChat() { var b = document.querySelector('#list .chat[aria-current="true"]'); return b ? { id: b.dataset.id, name: (document.getElementById('c-name') || {}).textContent || '' } : null; }
  function applyPins() {
    var list = document.getElementById('list'); if (!list) return;
    var items = [].slice.call(list.querySelectorAll('.chat[data-id]'));
    var pinned = items.filter(function (b) { return PINS[b.dataset.id]; });
    // move only when needed: a move wakes the list observer, which calls applyPins again (2+ pins used to loop forever and freeze the page)
    var inPlace = pinned.every(function (b, i) { return list.children[i] === b; });
    if (!inPlace) for (var i = pinned.length - 1; i >= 0; i--) list.insertBefore(pinned[i], list.firstChild);
    pinned.forEach(function (b) { var nm = b.querySelector('.mid b'); if (nm && !nm.querySelector('.lcx-pin')) nm.insertAdjacentHTML('beforeend', '<span class="lcx-pin" title="مثبّتة">📌</span>'); });
    items.forEach(function (b) { if (!PINS[b.dataset.id]) { var x = b.querySelector('.lcx-pin'); if (x) x.remove(); } });
    var pb = document.getElementById('lcx-pinbtn'), c = curChat();
    if (pb && c) pb.setAttribute('aria-pressed', String(!!PINS[c.id]));
  }
  function addPinBtn() {
    var bar = document.getElementById('chat-bar'); if (!bar || document.getElementById('lcx-pinbtn')) return;
    var ref = document.getElementById('c-mute') || document.getElementById('c-reload');
    var b = document.createElement('button'); b.type = 'button'; b.id = 'lcx-pinbtn'; b.title = 'تثبيت المحادثة فوق'; b.setAttribute('aria-label', 'تثبيت المحادثة فوق'); b.textContent = '📌';
    if (ref && ref.parentNode) ref.parentNode.insertBefore(b, ref); else bar.appendChild(b);
    b.addEventListener('click', async function () {
      var c = curChat(); if (!c) return; var on = !PINS[c.id]; b.disabled = true;
      var j = await call({ action: 'pin', chat_id: c.id, name: c.name, on: on }); b.disabled = false;
      if (j) { PINS = j.pins || {}; applyPins(); }
    });
  }
  async function loadPins() { var j = await call({ action: 'pins' }); if (j) { PINS = j.pins || {}; applyPins(); } }

  function me() { return (document.getElementById('who') || {}).textContent || ''; }
  function drawTeam() {
    var box = document.querySelector('#lcx-team .m'); if (!box) return;
    var who = me();
    box.innerHTML = TEAM.length ? TEAM.map(function (m) {
      var t = new Date(m.at);
      return '<div class="b' + (who && who.indexOf(m.author) > -1 ? ' me' : '') + '"><small>' + esc(m.author) + ' · ' + t.toLocaleString('ar-KW', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) + '</small><p>' + esc(m.body) + '</p>' +
        (m.ref_chat_id ? '<button type="button" class="ref" data-ref="' + esc(m.ref_chat_id) + '">💬 ' + esc(m.ref_name || 'محادثة عميل') + '</button>' : '') + '</div>';
    }).join('') : '<p style="text-align:center;color:#5C6352">ابدأوا الكلام هنا 👋 الرسايل دي للفريق بس، ما توصل لأي عميل.</p>';
    box.scrollTop = box.scrollHeight;
    box.querySelectorAll('[data-ref]').forEach(function (r) { r.addEventListener('click', function () {
      var b = document.querySelector('#list .chat[data-id="' + r.dataset.ref + '"]');
      if (b) { closeTeam(); b.click(); } else alert('المحادثة مو ظاهرة في القايمة الحين. دوّر عليها بالاسم: ' + r.textContent.replace('💬', '').trim());
    }); });
  }
  function badge() {
    var btn = document.getElementById('lcx-teambtn'); if (!btn) return;
    var n = TEAM.filter(function (m) { return m.id > SEEN && me().indexOf(m.author) < 0; }).length;
    btn.innerHTML = '👥 الفريق' + (n && !OPEN ? '<span class="d">' + n + '</span>' : '');
  }
  async function loadTeam() {
    var j = await call({ action: 'team', after: LAST }); if (!j) return;
    var add = j.messages || []; if (add.length) { TEAM = TEAM.concat(add).slice(-300); LAST = TEAM[TEAM.length - 1].id; if (OPEN) { SEEN = LAST; try { localStorage.setItem('lcx-team-seen', SEEN); } catch (e) {} drawTeam(); } }
    badge();
  }
  function closeTeam() { var w = document.getElementById('lcx-team'); if (w) w.remove(); OPEN = false; badge(); }
  function openTeam() {
    OPEN = true; SEEN = LAST; try { localStorage.setItem('lcx-team-seen', SEEN); } catch (e) {}
    var c = curChat();
    var w = document.createElement('div'); w.id = 'lcx-team'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'محادثة الفريق');
    w.innerHTML = '<div class="p"><div class="h"><span>👥 الفريق <small style="font-weight:400;color:#5C6352">(داخلي، ما يوصل لعميل)</small></span><button type="button" class="x" aria-label="إغلاق" style="border:0;background:none;font-size:1.3rem;cursor:pointer">✕</button></div><div class="m"></div>' +
      '<form><textarea placeholder="اكتب للفريق…" maxlength="2000"></textarea><div class="row">' +
      (c ? '<label><input type="checkbox" class="att"> أرفق محادثة: <b>' + esc(c.name) + '</b></label>' : '<span></span>') +
      '<button class="s" type="submit">إرسال</button></div></form></div>';
    document.body.appendChild(w);
    w.addEventListener('click', function (e) { if (e.target === w) closeTeam(); });
    w.querySelector('.x').addEventListener('click', closeTeam);
    w.querySelector('form').addEventListener('submit', async function (e) {
      e.preventDefault(); var ta = w.querySelector('textarea'), t = ta.value.trim(); if (!t) return;
      var att = w.querySelector('.att'); var body = { action: 'team_send', body: t };
      if (att && att.checked && c) { body.ref_chat_id = c.id; body.ref_name = c.name; }
      var btn = w.querySelector('.s'); btn.disabled = true; var j = await call(body); btn.disabled = false;
      if (j) { ta.value = ''; if (att) att.checked = false; await loadTeam(); drawTeam(); }
    });
    drawTeam(); badge();
  }
  function addTeamBtn() {
    if (document.getElementById('lcx-teambtn')) return;
    var app = document.getElementById('s-app'); if (!app || app.hidden) return;
    var b = document.createElement('button'); b.type = 'button'; b.id = 'lcx-teambtn'; b.textContent = '👥 الفريق';
    b.addEventListener('click', openTeam); document.body.appendChild(b);
  }

  var started = false;
  function boot() {
    var app = document.getElementById('s-app'); if (!app || app.hidden) return;
    addTeamBtn(); addPinBtn();
    if (!started) {
      started = true; loadPins(); loadTeam();
      setInterval(function () { if (!document.hidden) { loadTeam(); } }, 10000);
      setInterval(function () { if (!document.hidden) loadPins(); }, 30000);
      var list = document.getElementById('list');
      if (list) new MutationObserver(function () { applyPins(); }).observe(list, { childList: true });
    }
    applyPins();
  }
  setInterval(boot, 1000);
})();`;

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method === 'GET') return new Response(JS, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' } });
  const out = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...h, 'Content-Type': 'application/json' } });
  try {
    const tok = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
    if (!tok) return out({ error: 'login' }, 401);
    const me = await whoIs(tok);
    if (!me) return out({ error: 'denied' }, 403);
    const who = String(me.full_name || 'staff');
    const body = await req.json().catch(() => ({}));
    const pins = async () => { const { data } = await admin.from('inbox_pins').select('chat_id,name'); const o: Record<string, string> = {}; for (const p of data || []) o[p.chat_id] = p.name || '1'; return o };
    if (body.action === 'pins') return out({ pins: await pins() });
    if (body.action === 'pin') {
      const id = String(body.chat_id || '').trim(); if (!/^[0-9A-Za-z_-]{1,40}$/.test(id)) return out({ error: 'bad chat' }, 400);
      if (body.on === true) await admin.from('inbox_pins').upsert({ chat_id: id, name: String(body.name || '').slice(0, 80), pinned_by: who, pinned_at: new Date().toISOString() });
      else await admin.from('inbox_pins').delete().eq('chat_id', id);
      await admin.from('bot_admin_log').insert({ actor: 'inbox:' + who, action: body.on === true ? 'pin chat' : 'unpin chat', detail: { chat_id: id } });
      return out({ ok: true, pins: await pins() });
    }
    if (body.action === 'team') {
      const after = Math.max(0, Number(body.after) || 0);
      let q = admin.from('inbox_team_msgs').select('id,at,author,body,ref_chat_id,ref_name').order('id', { ascending: false }).limit(200);
      if (after > 0) q = q.gt('id', after);
      const { data, error } = await q; if (error) return out({ error: error.message }, 500);
      return out({ messages: (data || []).reverse() });
    }
    if (body.action === 'team_send') {
      const t = String(body.body || '').trim().slice(0, 2000); if (!t) return out({ error: 'empty' }, 400);
      const ref = body.ref_chat_id ? String(body.ref_chat_id).slice(0, 40) : null;
      const { error } = await admin.from('inbox_team_msgs').insert({ author: who, body: t, ref_chat_id: ref, ref_name: ref ? String(body.ref_name || '').slice(0, 80) : null });
      return error ? out({ error: error.message }, 500) : out({ ok: true });
    }
    return out({ error: 'bad action' }, 400);
  } catch (e) { return out({ error: String((e as Error)?.message || e).slice(0, 200) }, 500) }
});

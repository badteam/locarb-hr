// LoCarb: owners paste a NEW Rabt API key in the portal (locarbkw.com/my/keys) — Badr 23/11/2026, after the Instagram hack.
// The key never shows anywhere: it is tested against Rabt first (templates + chats), then saved to private_settings.rabt_api_key;
// the old one is kept as rabt_api_key_prev (server only) so we can roll back. Only the last 4 characters come back.
// GET ?js=1 → the card script for the keys page. POST {action:'status'} · {action:'set_rabt', key} · {action:'rollback_rabt'}
// v5 (3/12): Claude box (brain) + OpenAI box (voice/images) + Google Wallet JSON box (HR rpc gwallet_set_key / gwallet_key_status).
// v6 (10/12): keys page = Badr only (Badr 9/12). Other owners get 403.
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
  return me && me.is_keys_admin === true ? me : null;  // v6 (10/12): Badr only (my_portal.is_keys_admin)
}
const get = async (k: string) => (await admin.from('private_settings').select('value').eq('key', k).maybeSingle()).data?.value || '';
const put = (k: string, v: string) => admin.from('private_settings').upsert({ key: k, value: v }, { onConflict: 'key' });
async function test(key: string) {
  const h = { Authorization: 'Bearer ' + key };
  const a = await fetch('https://rabtcrm.com/api/v1/templates', { headers: h }).catch(() => null);
  const b = await fetch('https://rabtcrm.com/api/v1/chats?limit=1', { headers: h }).catch(() => null);
  const ok = !!a?.ok && !!b?.ok;
  return { ok, templates: a?.status ?? 0, chats: b?.status ?? 0 };
}
// v3 (3/12): the bot's brain is Claude (ai_api_key = anthropic_api_key); OpenAI (openai_api_key) = voice + images only.
async function testClaude(key: string) {
  const m = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'claude-haiku-5-5', max_tokens: 5, messages: [{ role: 'user', content: 'hi' }] }) }).catch(() => null);
  return { ok: !!m?.ok, status: m?.status ?? 0, err: m && !m.ok ? String(((await m.json().catch(() => ({}))) as any)?.error?.message || '').slice(0, 120) : '' };
}
// v2 (24/11): OpenAI key — tested with a tiny chat call
async function testAi(key: string) {
  const m = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4.1-mini', max_tokens: 3, messages: [{ role: 'user', content: 'hi' }] }) }).catch(() => null);
  return { ok: !!m?.ok, status: m?.status ?? 0, err: m && !m.ok ? String(((await m.json().catch(() => ({}))) as any)?.error?.message || '').slice(0, 120) : '' };
}

const JS = `(function () {
  var API = 'https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/key-rotate';
  var sb = window.supabase.createClient('${HR_URL}', '${HR_KEY}', { auth: { persistSession: true, storageKey: 'locarb-portal-auth' } });
  var box = null;
  async function call(body) {
    var s = (await sb.auth.getSession()).data.session; if (!s) return { error: 'سجّل دخول البوابة أول' };
    var r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify(body) });
    return r.json().catch(function () { return { error: 'السيرفر ما رد' }; });
  }
  function msg(t, bad) { var m = box.querySelector('.kr-msg'); m.textContent = t; m.style.color = bad ? 'var(--danger)' : 'var(--leaf)'; }
  async function draw() {
    var st = await call({ action: 'status' });
    box.innerHTML = '<h2>🔑 تغيير مفتاح ربط</h2>' +
      '<p class="quiet">اعمل مفتاح جديد من ربط (الإعدادات ← المطورين) بنفس الصلاحيات، والزقه هنا. بنجرّبه الأول، ولو اشتغل البوت يبدأ يستخدمه على طول. المفتاح ما بيظهر لأي حد بعدين.</p>' +
      (st && st.current_last4 ? '<p class="quiet">المفتاح الحالي ينتهي بـ <b class="num">' + st.current_last4 + '</b>' + (st.prev_last4 ? ' · القديم المحفوظ للرجوع: <b class="num">' + st.prev_last4 + '</b>' : '') + '</p>' : '') +
      '<input type="password" class="kr-in" autocomplete="off" spellcheck="false" placeholder="الزق المفتاح الجديد هنا" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--line);font:inherit;direction:ltr">' +
      '<div class="acts" style="margin-top:8px"><button type="button" class="kr-save" style="background:var(--orange);color:#fff;border:0;padding:8px 16px;font-weight:700">جرّب واحفظ</button>' +
      (st && st.prev_last4 ? '<button type="button" class="kr-back">رجّع المفتاح القديم</button>' : '') + '</div>' +
      '<p class="kr-msg" style="font-size:.85rem;margin:6px 0 0"></p>' +
      '<hr style="border:0;border-top:1px solid var(--line);margin:14px 0">' +
      '<h2>🧠 مفتاح Claude (عقل البوت)</h2>' +
      (st && st.cl_last4 ? '<p class="quiet">الحالي ينتهي بـ <b class="num">' + st.cl_last4 + '</b> · ' + (st.cl_ok ? '<b style="color:var(--leaf)">شغال ✅</b>' : '<b style="color:var(--danger)">واقف ❌ ' + (st.cl_err || '') + '</b>') + '</p>' : '') +
      '<p class="quiet">من console.anthropic.com ← API keys (يبدأ بـ sk-ant-).</p>' +
      '<input type="password" class="cl-in" autocomplete="off" spellcheck="false" placeholder="الزق مفتاح Claude الجديد" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--line);font:inherit;direction:ltr">' +
      '<div class="acts" style="margin-top:8px"><button type="button" class="cl-save" style="background:var(--orange);color:#fff;border:0;padding:8px 16px;font-weight:700">جرّب واحفظ</button></div>' +
      '<p class="cl-msg" style="font-size:.85rem;margin:6px 0 0"></p>' +
      '<hr style="border:0;border-top:1px solid var(--line);margin:14px 0">' +
      '<h2>🎙️ مفتاح OpenAI (الفويس والصور)</h2>' +
      (st && st.ai_last4 ? '<p class="quiet">الحالي ينتهي بـ <b class="num">' + st.ai_last4 + '</b> · ' + (st.ai_ok ? '<b style="color:var(--leaf)">شغال ✅</b>' : '<b style="color:var(--danger)">واقف ❌ ' + (st.ai_err || '') + '</b>') + '</p>' : '') +
      '<p class="quiet">من platform.openai.com ← API keys (يبدأ بـ sk- ومو sk-ant-).</p>' +
      '<input type="password" class="ai-in" autocomplete="off" spellcheck="false" placeholder="الزق مفتاح OpenAI الجديد" style="width:100%;padding:12px;border-radius:12px;border:1px solid var(--line);font:inherit;direction:ltr">' +
      '<div class="acts" style="margin-top:8px"><button type="button" class="ai-save" style="background:var(--orange);color:#fff;border:0;padding:8px 16px;font-weight:700">جرّب واحفظ</button></div>' +
      '<p class="ai-msg" style="font-size:.85rem;margin:6px 0 0"></p>' +
      '<hr style="border:0;border-top:1px solid var(--line);margin:14px 0">' +
      '<h2>📄 مفتاح Google Wallet</h2>' +
      '<p class="quiet gw-st">…</p>' +
      '<p class="quiet">ملف JSON لحساب الخدمة locarb-wallet من Google Cloud (IAM ← Service accounts ← Keys). بينحفظ في الخزنة وما بيظهر لحد.</p>' +
      '<input type="file" class="gw-in" accept=".json,application/json" style="width:100%;padding:10px;border-radius:12px;border:1px solid var(--line);font:inherit">' +
      '<div class="acts" style="margin-top:8px"><button type="button" class="gw-save" style="background:var(--orange);color:#fff;border:0;padding:8px 16px;font-weight:700">ارفع واحفظ</button></div>' +
      '<p class="gw-msg" style="font-size:.85rem;margin:6px 0 0"></p>';
    (async function () {
      var el = box.querySelector('.gw-st');
      try { var r = await sb.rpc('gwallet_key_status'); var g = r.data;
        el.innerHTML = r.error ? 'ما قدرت أقرا الحالة' : (g && g.stored ? 'محفوظ ✅ · ' + (g.email || '') + ' · المفتاح ينتهي بـ <b class="num">' + (g.key_id || '') + '</b>' + (g.at ? ' · ' + new Date(g.at).toLocaleDateString('ar-KW') : '') : 'لسه ما انرفع ملف'); }
      catch (e) { el.textContent = 'ما قدرت أقرا الحالة'; }
    })();
    box.querySelector('.kr-save').addEventListener('click', async function () {
      var inp = box.querySelector('.kr-in'), k = inp.value.trim(); if (k.length < 20) { msg('المفتاح قصير، الزقه كامل.', true); return; }
      this.disabled = true; msg('بنجرّبه مع ربط…');
      var j = await call({ action: 'set_rabt', key: k }); inp.value = ''; this.disabled = false;
      if (j.error) { msg('ما انحفظ: ' + j.error, true); return; }
      msg('✅ اشتغل وانحفظ. المفتاح الجديد ينتهي بـ ' + j.last4 + '. تقدر تمسح القديم من ربط الحين.');
      try { await sb.rpc('sanad_mark_rotated', { p_key: 'rabt_api_key', p_last4: j.last4, p_note: 'اتغيّر من خانة مفتاح ربط' }); } catch (e) {}
      setTimeout(draw, 4000);
    });
    box.querySelector('.ai-save').addEventListener('click', async function () {
      var inp = box.querySelector('.ai-in'), k = inp.value.trim(), m = box.querySelector('.ai-msg');
      if (k.indexOf('sk-') !== 0 || k.indexOf('sk-ant-') === 0) { m.textContent = 'مفتاح OpenAI لازم يبدأ بـ sk- (ومفتاح Claude حطه في الخانة اللي فوق)'; m.style.color = 'var(--danger)'; return; }
      this.disabled = true; m.textContent = 'بنجرّبه مع OpenAI…'; m.style.color = '';
      var j = await call({ action: 'set_ai', key: k }); inp.value = ''; this.disabled = false;
      if (j.error) { m.textContent = 'ما انحفظ: ' + j.error; m.style.color = 'var(--danger)'; return; }
      m.textContent = '✅ اشتغل وانحفظ (' + j.last4 + '). الفويس والصور شغالين.'; m.style.color = 'var(--leaf)';
      try { await sb.rpc('sanad_mark_rotated', { p_key: 'openai', p_last4: j.last4, p_note: 'اتغيّر من خانة المفاتيح' }); } catch (e) {}
      setTimeout(draw, 4000);
    });
    box.querySelector('.cl-save').addEventListener('click', async function () {
      var inp = box.querySelector('.cl-in'), k = inp.value.trim(), m = box.querySelector('.cl-msg');
      if (k.indexOf('sk-ant-') !== 0) { m.textContent = 'مفتاح Claude لازم يبدأ بـ sk-ant-'; m.style.color = 'var(--danger)'; return; }
      this.disabled = true; m.textContent = 'بنجرّبه مع Claude…'; m.style.color = '';
      var j = await call({ action: 'set_claude', key: k }); inp.value = ''; this.disabled = false;
      if (j.error) { m.textContent = 'ما انحفظ: ' + j.error; m.style.color = 'var(--danger)'; return; }
      m.textContent = '✅ اشتغل وانحفظ (' + j.last4 + '). البوت شغال عليه.'; m.style.color = 'var(--leaf)';
      setTimeout(draw, 4000);
    });
    box.querySelector('.gw-save').addEventListener('click', async function () {
      var f = box.querySelector('.gw-in').files[0], m = box.querySelector('.gw-msg');
      if (!f) { m.textContent = 'اختار ملف JSON الأول'; m.style.color = 'var(--danger)'; return; }
      if (f.size > 20000) { m.textContent = 'الملف كبير، مو ملف مفتاح'; m.style.color = 'var(--danger)'; return; }
      this.disabled = true; m.textContent = 'بنحفظه…'; m.style.color = '';
      var txt = await f.text(); var r = await sb.rpc('gwallet_set_key', { p_json: txt }); this.disabled = false; box.querySelector('.gw-in').value = '';
      if (r.error) { m.textContent = 'ما انحفظ: ' + r.error.message; m.style.color = 'var(--danger)'; return; }
      m.textContent = '✅ انحفظ (' + (r.data && r.data.key_id || '') + ')'; m.style.color = 'var(--leaf)'; setTimeout(draw, 3000);
    });
    var bk = box.querySelector('.kr-back');
    if (bk) bk.addEventListener('click', async function () { if (!confirm('ترجّع المفتاح القديم؟')) return; var j = await call({ action: 'rollback_rabt' }); if (j.error) msg(j.error, true); else { msg('رجع المفتاح القديم (' + j.last4 + ').'); setTimeout(draw, 2500); } });
  }
  function mount() {
    var v = document.getElementById('view'); if (!v || !v.querySelector('.kpis')) return false;
    if (!box || !document.body.contains(box)) { box = document.createElement('section'); box.className = 'box'; box.id = 'key-rotate'; v.insertBefore(box, v.firstChild); draw(); }
    return true;
  }
  setInterval(mount, 800);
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
    if (!me) return out({ error: 'لبدر بس' }, 403);
    const body = await req.json().catch(() => ({}));
    const who = String(me.full_name || 'owner');
    if (body.action === 'status') {
      const cur = await get('rabt_api_key'), prev = await get('rabt_api_key_prev');
      const ai = await get('openai_api_key'), aiPrev = await get('openai_api_key_prev');
      const ait = ai ? await testAi(ai) : { ok: false, status: 0, err: '' };
      const cl = await get('ai_api_key'); const clt = cl ? await testClaude(cl) : { ok: false, status: 0, err: '' };
      return out({ current_last4: cur ? cur.slice(-4) : null, prev_last4: prev ? prev.slice(-4) : null,
        ai_last4: ai ? ai.slice(-4) : null, ai_prev_last4: aiPrev ? aiPrev.slice(-4) : null, ai_ok: ait.ok, ai_err: ait.err,
        cl_last4: cl ? cl.slice(-4) : null, cl_ok: clt.ok, cl_err: clt.err });
    }
    if (body.action === 'set_ai') {
      const key = String(body.key || '').trim();
      if (!/^sk-[A-Za-z0-9_\-]{20,300}$/.test(key) || key.startsWith('sk-ant-')) return out({ error: 'مفتاح OpenAI لازم يبدأ بـ sk-' }, 400);
      const cur = await get('openai_api_key');
      if (key === cur) return out({ error: 'ده نفس المفتاح الحالي' }, 400);
      const t = await testAi(key);
      if (!t.ok) return out({ error: `OpenAI رفض المفتاح (${t.status}) ${t.err}` }, 400);
      if (cur) await put('openai_api_key_prev', cur);
      const { error } = await put('openai_api_key', key);
      if (error) return out({ error: error.message }, 500);
      await admin.from('bot_admin_log').insert({ actor: 'keys:' + who, action: 'openai key rotated', detail: { new_last4: key.slice(-4), old_last4: cur ? cur.slice(-4) : null } });
      return out({ ok: true, last4: key.slice(-4) });
    }
    if (body.action === 'set_claude') {
      const key = String(body.key || '').trim();
      if (!/^sk-ant-[A-Za-z0-9_\-]{20,300}$/.test(key)) return out({ error: 'مفتاح Claude لازم يبدأ بـ sk-ant-' }, 400);
      const cur = await get('ai_api_key');
      if (key === cur) return out({ error: 'ده نفس المفتاح الحالي' }, 400);
      const t = await testClaude(key);
      if (!t.ok) return out({ error: `Claude رفض المفتاح (${t.status}) ${t.err}` }, 400);
      if (cur) await put('ai_api_key_prev', cur);
      const { error } = await put('ai_api_key', key);
      if (error) return out({ error: error.message }, 500);
      await put('anthropic_api_key', key);
      await admin.from('bot_admin_log').insert({ actor: 'keys:' + who, action: 'claude key rotated', detail: { new_last4: key.slice(-4), old_last4: cur ? cur.slice(-4) : null } });
      return out({ ok: true, last4: key.slice(-4) });
    }
    if (body.action === 'set_rabt') {
      const key = String(body.key || '').trim();
      if (key.length < 20 || key.length > 400 || /\s/.test(key)) return out({ error: 'شكل المفتاح غلط' }, 400);
      const cur = await get('rabt_api_key');
      if (key === cur) return out({ error: 'ده نفس المفتاح الحالي' }, 400);
      const t = await test(key);
      if (!t.ok) return out({ error: `ربط رفض المفتاح (القوالب ${t.templates}، المحادثات ${t.chats}). تأكد من الصلاحيات.` }, 400);
      if (cur) await put('rabt_api_key_prev', cur);
      const { error } = await put('rabt_api_key', key);
      if (error) return out({ error: error.message }, 500);
      await admin.from('bot_admin_log').insert({ actor: 'keys:' + who, action: 'rabt key rotated', detail: { new_last4: key.slice(-4), old_last4: cur ? cur.slice(-4) : null } });
      return out({ ok: true, last4: key.slice(-4) });
    }
    if (body.action === 'rollback_rabt') {
      const prev = await get('rabt_api_key_prev'), cur = await get('rabt_api_key');
      if (!prev) return out({ error: 'ما فيه مفتاح قديم محفوظ' }, 400);
      await put('rabt_api_key', prev); if (cur) await put('rabt_api_key_prev', cur);
      await admin.from('bot_admin_log').insert({ actor: 'keys:' + who, action: 'rabt key rollback', detail: { now_last4: prev.slice(-4) } });
      return out({ ok: true, last4: prev.slice(-4) });
    }
    return out({ error: 'bad action' }, 400);
  } catch (e) { return out({ error: String((e as Error)?.message || e).slice(0, 200) }, 500) }
});

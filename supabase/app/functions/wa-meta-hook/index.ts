// wa-meta-hook (Badr 23/12/2026, stage 2 of moving WhatsApp from Rabt to Meta directly; plan: locarb-map docs/WHATSAPP-META-PLAN.md).
// A LISTENER ONLY. It receives Meta's WhatsApp webhooks for our own app (locarb1) beside Rabt and stores them in
// public.wa_meta_events. It never sends anything, never writes wa_messages, and nothing reads its table yet.
// Purpose: prove that messages, quoted replies (context.id) and the team's phone-app replies (smb_message_echoes) reach us.
// Security: GET = Meta's subscribe handshake (hub.verify_token must equal private_settings.meta_verify_token).
//           POST = only stored when X-Hub-Signature-256 matches HMAC-SHA256(meta_app_secret, raw body). No secret → 503, nothing stored.
// Deploy with verify_jwt = false (Meta does not send a Supabase JWT). Off switch: remove the webhook in the Meta app, or delete meta_app_secret.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const MAX_BODY = 1_000_000;

let memo: { at: number; v: Record<string, string> } = { at: 0, v: {} };
async function secrets() {
  if (Date.now() - memo.at < 60_000) return memo.v;
  const { data } = await admin.from('private_settings').select('key,value').in('key', ['meta_app_secret', 'meta_verify_token']);
  const v: Record<string, string> = {}; for (const r of data || []) v[r.key] = String(r.value ?? '');
  memo = { at: Date.now(), v }; return v;
}
function hex(buf: ArrayBuffer) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('') }
function sameText(a: string, b: string) {   // constant time for equal lengths
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function signatureOk(secret: string, raw: Uint8Array, header: string | null) {
  if (!secret || !header || !header.startsWith('sha256=')) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = hex(await crypto.subtle.sign('HMAC', key, raw));
  return sameText(mac, header.slice(7).toLowerCase());
}
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '');
const phoneOf = (s: unknown) => { const d = digits(s); return d.startsWith('965') && d.length === 11 ? d.slice(3) : d };
function textOf(m: any): string | null {
  return m?.text?.body ?? m?.image?.caption ?? m?.video?.caption ?? m?.document?.caption ?? m?.button?.text
    ?? m?.interactive?.button_reply?.title ?? m?.interactive?.list_reply?.title ?? m?.reaction?.emoji ?? null;
}
function rowOf(field: string, m: any, fromMe: boolean, meta: any) {
  const ts = Number(m?.timestamp);
  return {
    field, wamid: m?.id ? String(m.id).slice(0, 200) : null, from_me: fromMe,
    phone: phoneOf(fromMe ? m?.to : m?.from) || null, msg_type: m?.type ? String(m.type).slice(0, 40) : null,
    body: textOf(m)?.slice(0, 4000) ?? null, context_id: m?.context?.id ? String(m.context.id).slice(0, 200) : null,
    context_from: m?.context?.from ? phoneOf(m.context.from) : null, phone_number_id: meta?.phone_number_id ? String(meta.phone_number_id) : null,
    ts: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString() : null, payload: m,
  };
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  if (req.method === 'GET') {
    const s = await secrets();
    const ok = u.searchParams.get('hub.mode') === 'subscribe' && !!s.meta_verify_token && sameText(String(u.searchParams.get('hub.verify_token') || ''), s.meta_verify_token);
    return ok ? new Response(String(u.searchParams.get('hub.challenge') || ''), { status: 200 }) : new Response('forbidden', { status: 403 });
  }
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const raw = new Uint8Array(await req.arrayBuffer());
  if (raw.byteLength > MAX_BODY) return new Response('too large', { status: 413 });
  const s = await secrets();
  if (!s.meta_app_secret) return new Response('not configured', { status: 503 });
  if (!(await signatureOk(s.meta_app_secret, raw, req.headers.get('X-Hub-Signature-256')))) return new Response('bad signature', { status: 401 });
  let body: any; try { body = JSON.parse(new TextDecoder().decode(raw)) } catch { return new Response('bad json', { status: 400 }) }
  if (body?.object !== 'whatsapp_business_account') return new Response('ok');
  const rows: any[] = [];
  for (const e of body.entry || []) for (const ch of e.changes || []) {
    const v = ch?.value || {}; const field = String(ch?.field || '');
    if (field === 'messages') for (const m of v.messages || []) rows.push(rowOf(field, m, false, v.metadata));
    else if (field === 'smb_message_echoes') for (const m of v.message_echoes || []) rows.push(rowOf(field, m, true, v.metadata));
  }
  const keep = rows.filter(r => r.wamid);
  if (keep.length) {
    const { error } = await admin.from('wa_meta_events').upsert(keep, { onConflict: 'field,wamid', ignoreDuplicates: true });
    if (error) { console.error('store', error.message); return new Response('store failed', { status: 500 }) }   // Meta retries
  }
  return new Response('ok');
});

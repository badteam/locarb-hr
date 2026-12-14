import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
// owners-telegram-in (HR, 7 Dec 2026): Telegram webhook front for the owners bot.
// Voice/audio messages are transcribed by the APP function tg-voice (OpenAI key stays in APP), then the update is passed to
// owners-telegram as a normal text message. Everything else is passed through unchanged. Same secret header as the bot.
// NOTE: running owners-telegram ?setup=1 points the webhook back at the bot directly (voice stops working) — re-point it here.
// v2 (14 Dec 2026): the «أوقف التنبيه» button of سند (monitor-run) is handled HERE and never reaches owners-telegram:
//   callback data "mon_ack:<first>-<last>" stops the repeats for those incidents (public.monitor_tg_ack),
//   "mon_test" answers the test alert. Every other update is passed through exactly as in v1.
//   GET still answers "ok" (سند pings it to know the bot's door is open).
const URL_HR = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_HR, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const BOT = `${URL_HR}/functions/v1/owners-telegram`;
const cache = new Map<string, string>();
async function secret(k: string): Promise<string> {
  if (cache.has(k)) return cache.get(k)!;
  const { data } = await admin.rpc("get_app_secret", { p_key: k });
  const v = (data as string | null) ?? ""; if (v) cache.set(k, v); return v;
}
const eq = (a: string, b: string) => { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; };

async function tg(method: string, body: unknown) {
  const token = await secret("tg_bot_token"); if (!token) return null;
  return await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    .then((r) => r.json()).catch(() => null);
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

// سند alert button. Returns true when the update was handled here.
async function monitorButton(update: any): Promise<boolean> {
  const cq = update?.callback_query; const data = String(cq?.data ?? "");
  if (!cq || !(data === "mon_test" || data.startsWith("mon_ack:"))) return false;
  const msg = cq.message;
  const done = async (note: string) => {
    if (!msg) return;
    await tg("editMessageReplyMarkup", { chat_id: msg.chat.id, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } });
    await tg("sendMessage", { chat_id: msg.chat.id, text: note, parse_mode: "HTML", reply_to_message_id: msg.message_id, allow_sending_without_reply: true });
  };
  if (data === "mon_test") {
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: "تمام، الزر يشتغل ✅" });
    await done("✅ الزر يشتغل. لما يطيح موقع، هذا الزر يوقف تكرار التنبيه.");
    return true;
  }
  const m = data.match(/^mon_ack:(\d+)-(\d+)$/);
  if (!m) { await tg("answerCallbackQuery", { callback_query_id: cq.id }); return true; }
  const { data: r, error } = await admin.rpc("monitor_tg_ack", { p_from: Number(m[1]), p_to: Number(m[2]), p_uid: cq.from.id });
  if (error || !r?.ok) {
    console.error("monitor_tg_ack", error?.message ?? r?.reason);
    await tg("answerCallbackQuery", { callback_query_id: cq.id, text: r?.reason === "not_owner" ? "الإيقاف للملاك بس." : "ما قدرت أوقفه، جرّب مرة ثانية.", show_alert: true });
    return true;
  }
  // remove the button from every copy of the alert (other owners' chats too)
  const seen = new Set<string>();
  for (const list of (r.msgs || []) as any[]) for (const x of (list || [])) {
    const k = `${x.chat}:${x.id}`; if (seen.has(k)) continue; seen.add(k);
    await tg("editMessageReplyMarkup", { chat_id: x.chat, message_id: x.id, reply_markup: { inline_keyboard: [] } });
  }
  await tg("answerCallbackQuery", { callback_query_id: cq.id, text: r.stopped ? "وقّفت التنبيه ✅" : "التنبيه موقوف من قبل." });
  const names = ((r.names || []) as string[]).map(esc).join("، ");
  await done(r.stopped
    ? `🛑 وقّفت التكرار${names ? ` لـ: ${names}` : ""}.\nسند يكمل يفحص، ولما يرجع الموقع يوصلك «رجع يشتغل».`
    : "التنبيه هذا موقوف من قبل.");
  return true;
}

async function transcribe(file_id: string): Promise<string> {
  const token = await secret("tg_bot_token"); if (!token) return "";
  const f = await fetch(`https://api.telegram.org/bot${token}/getFile`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file_id }) }).then((r) => r.json()).catch(() => null);
  if (!f?.ok) return "";
  const a = await fetch(`https://api.telegram.org/file/bot${token}/${f.result.file_path}`); if (!a.ok) return "";
  const bytes = new Uint8Array(await a.arrayBuffer());
  const base = await secret("app_url"), akey = await secret("app_anon_key"), tok = await secret("app_tg_bridge_token");
  if (!base || !tok) return "";
  const r = await fetch(`${base}/functions/v1/tg-voice`, { method: "POST", headers: { apikey: akey, Authorization: `Bearer ${akey}`, "x-tg-token": tok, "content-type": "application/octet-stream" }, body: bytes });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) { console.error("tg-voice", r.status, j?.error); return ""; }
  return String(j.text ?? "").trim();
}

async function pass(update: any, hdr: string) {
  try { if (await monitorButton(update)) return; } catch (e) { console.error("monitor button", e); return; }
  const m = update?.message;
  if (m && (m.voice || m.audio) && !m.from?.is_bot) {
    try {
      const t = await transcribe((m.voice ?? m.audio).file_id);
      if (t) { const cap = String(m.caption ?? "").trim(); delete m.voice; delete m.audio; delete m.caption; m.text = (cap ? cap + "\n" : "") + t; }
    } catch (e) { console.error("voice", e); }
  }
  await fetch(BOT, { method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": hdr }, body: JSON.stringify(update) }).catch((e) => console.error("forward", e));
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const hdr = req.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "";
  const sec = await secret("tg_webhook_secret");
  if (!sec || !hdr || !eq(sec, hdr)) return new Response("no", { status: 401 });
  const update = await req.json().catch(() => null);
  if (!update) return new Response("ok");
  EdgeRuntime.waitUntil(pass(update, hdr));
  return new Response("ok");
});

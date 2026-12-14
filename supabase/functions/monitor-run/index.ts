import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// سند (system monitor). Checks every active monitor target and stores the results with public.monitor_record().
// Called every 5 minutes by pg_cron with the monitor_run_token in x-monitor-token.
// When a system goes down or comes back, it emails monitor_settings.alert_emails through Resend
// (key in private.app_secrets 'resend_api_key'; without it only the portal bell is used).
// Body {"test_email": true} sends a test email instead of running the checks.
// v4 (14 Dec 2026): Telegram alerts through the existing owners bot (token 'tg_bot_token').
//   Off until monitor_settings.tg_enabled = true. While a system is down and nobody pressed «أوقف التنبيه»,
//   a new alert goes out every tg_repeat_minutes (default 5) to monitor_tg_recipients() (default: Badr's private chat).
//   All systems that are down in one run share one message; its button stops the repeats for them (handled in owners-telegram-in).
//   When a system comes back, one «رجع يشتغل» message goes out and the old button is removed.
//   Body {"test_telegram": true} sends one test alert with the button (works even while tg_enabled is off).
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function check(t: any) {
  const started = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const res = await fetch(t.url, { headers: { "User-Agent": "LoCarb-Sanad/1.0", ...(t.headers || {}) }, signal: ctl.signal, redirect: "follow" });
    await res.body?.cancel();
    const ms = Date.now() - started;
    const okStatus = (t.expect_status || [200]).includes(res.status);
    let error: string | null = null;
    if (!okStatus) error = `رد غير متوقع (${res.status})`;
    else if (ms > t.slow_ms) error = `بطيء جداً (${(ms / 1000).toFixed(1)} ثانية)`;
    return { id: t.id, ok: okStatus && ms <= t.slow_ms, status: res.status, ms, error };
  } catch (e) {
    const ms = Date.now() - started;
    const msg = (e as Error).name === "AbortError" ? "ما رد خلال 15 ثانية" : `ما قدرت أوصل له: ${(e as Error).message}`.slice(0, 200);
    return { id: t.id, ok: false, status: null, ms, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

async function sendEmail(to: string[], subject: string, rows: any[]) {
  const { data: key } = await db.rpc("get_app_secret", { p_key: "resend_api_key" });
  if (!key || !to?.length) return { sent: false, reason: key ? "no recipients" : "no resend key" };
  const list = rows.map((c) => c.kind === "down"
    ? `<li style="margin:8px 0"><b style="color:#B91C1C">عطل:</b> ${esc(c.name)}<br><span style="color:#555">${esc(c.error || "ما يرد")}</span><br><a href="${esc(c.url)}">${esc(c.url)}</a></li>`
    : c.kind === "up"
    ? `<li style="margin:8px 0"><b style="color:#1F8A4C">رجع يشتغل:</b> ${esc(c.name)}<br><span style="color:#555">توقف ${esc(c.minutes)} دقيقة</span></li>`
    : `<li style="margin:8px 0">${esc(c.text)}</li>`).join("");
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;line-height:1.7"><h2 style="margin:0 0 8px">سند · مراقبة أنظمة لوكارب</h2><ul style="padding-inline-start:18px">${list}</ul><p style="color:#777;font-size:13px">سند يفحص أنظمتك كل 5 دقايق. <a href="https://badteam.github.io/locarb-hr/monitor">افتح صفحة سند</a></p></div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: "سند - LoCarb <onboarding@resend.dev>", to, subject, html }),
  });
  const body = await res.text();
  if (!res.ok) console.error("resend", res.status, body);
  return { sent: res.ok, status: res.status, body: body.slice(0, 300) };
}

// ---------- Telegram (v4) ----------
const tgCache: Record<string, string> = {};
async function appSecret(k: string) {
  if (tgCache[k]) return tgCache[k];
  const { data } = await db.rpc("get_app_secret", { p_key: k });
  const v = (data as string | null) ?? "";
  if (v) tgCache[k] = v;
  return v;
}
async function tg(method: string, body: unknown) {
  const token = await appSecret("tg_bot_token");
  if (!token) return { ok: false, description: "no tg_bot_token" };
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }).then((x) => x.json()).catch((e) => ({ ok: false, description: String(e) }));
  if (!r?.ok) console.error("tg", method, r?.description);
  return r;
}
function kwTime(d: string | Date) {
  const t = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kuwait", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(d));
  const h = t.find((x) => x.type === "hour")?.value, m = t.find((x) => x.type === "minute")?.value;
  const pm = (t.find((x) => x.type === "dayPeriod")?.value || "").toLowerCase().startsWith("p");
  return `${h}:${m} ${pm ? "م" : "ص"}`;
}
const minsSince = (d: string) => Math.max(1, Math.round((Date.now() - new Date(d).getTime()) / 60000));
type Msg = { chat: number; id: number };

async function stripButtons(msgs: Msg[]) {
  for (const m of msgs || []) await tg("editMessageReplyMarkup", { chat_id: m.chat, message_id: m.id, reply_markup: { inline_keyboard: [] } });
}
async function sendAll(to: number[], text: string, button?: { text: string; data: string }) {
  const out: Msg[] = [];
  for (const chat of to) {
    const r = await tg("sendMessage", {
      chat_id: chat, text, parse_mode: "HTML", disable_web_page_preview: true,
      ...(button ? { reply_markup: { inline_keyboard: [[{ text: button.text, callback_data: button.data }]] } } : {}),
    });
    if (r?.ok) out.push({ chat, id: r.result.message_id });
  }
  return out;
}

async function telegramStep(test = false) {
  const { data: s } = await db.from("monitor_settings").select("tg_enabled, tg_repeat_minutes").eq("id", 1).single();
  if (!test && !s?.tg_enabled) return { skipped: "off" };
  const { data: to, error: re } = await db.rpc("monitor_tg_recipients");
  if (re) return { error: re.message };
  if (!to?.length) return { skipped: "no recipients" };
  const repeat = Math.max(1, s?.tg_repeat_minutes ?? 5);

  if (test) {
    const sent = await sendAll(to, `🧪 <b>تجربة من سند</b>\nهكذا يوصلك التنبيه لما يطيح أي موقع. يتكرر كل ${repeat} دقايق لين تضغط الزر تحت.\nاضغط الزر الحين عشان تتأكد إنه يشتغل.`, { text: "🛑 أوقف التنبيه", data: "mon_test" });
    return { test: true, sent: sent.length };
  }

  const now = Date.now();
  // 1) still down, not stopped, and due for a (re)send
  const { data: open, error: e1 } = await db.from("monitor_incidents")
    .select("id, started_at, last_error, tg_sent_count, tg_last_sent_at, tg_last_msgs, monitor_targets(name, url)")
    .is("resolved_at", null).is("tg_acked_at", null).order("id");
  if (e1) return { error: e1.message };
  const due = (open || []).filter((i: any) => !i.tg_last_sent_at || now - new Date(i.tg_last_sent_at).getTime() >= repeat * 60000 - 45000);
  let alerts = 0;
  if (due.length) {
    const lines = due.map((i: any) => {
      const t = i.monitor_targets || {};
      return `🔴 <b>${esc(t.name)}</b>\nالسبب: ${esc(i.last_error || "ما يرد")}\nواقف من ${kwTime(i.started_at)} (${minsSince(i.started_at)} دقيقة)\n${esc(t.url)}`;
    });
    const n = Math.max(...due.map((i: any) => (i.tg_sent_count || 0) + 1));
    const head = due.length === 1 ? "🚨 <b>سند: موقع واقف</b>" : `🚨 <b>سند: ${due.length} مواقع واقفة</b>`;
    const text = `${head}\n\n${lines.join("\n\n")}\n\nتنبيه رقم ${n}. يتكرر كل ${repeat} دقايق لين تضغط «أوقف التنبيه».`;
    const ids = due.map((i: any) => i.id);
    for (const i of due) await stripButtons(i.tg_last_msgs || []);
    const sent = await sendAll(to, text.slice(0, 4000), { text: "🛑 أوقف التنبيه", data: `mon_ack:${Math.min(...ids)}-${Math.max(...ids)}` });
    if (sent.length) {
      for (const i of due) {
        await db.from("monitor_incidents").update({
          tg_sent_count: (i.tg_sent_count || 0) + 1, tg_last_sent_at: new Date().toISOString(), tg_last_msgs: sent,
        }).eq("id", i.id);
      }
      alerts = sent.length;
    }
  }

  // 2) came back: one «رجع يشتغل» for incidents we had alerted about (stopped or not)
  const { data: back, error: e2 } = await db.from("monitor_incidents")
    .select("id, started_at, resolved_at, tg_last_msgs, tg_acked_at, monitor_targets(name)")
    .not("resolved_at", "is", null).gt("tg_sent_count", 0).is("tg_up_sent_at", null)
    .gte("resolved_at", new Date(now - 86400000).toISOString()).order("id");
  if (e2) return { error: e2.message, alerts };
  let ups = 0;
  if (back?.length) {
    const lines = back.map((i: any) => {
      const mins = Math.max(1, Math.round((new Date(i.resolved_at).getTime() - new Date(i.started_at).getTime()) / 60000));
      return `✅ <b>${esc(i.monitor_targets?.name)}</b> رجع يشتغل، وقف ${mins} دقيقة.`;
    });
    for (const i of back) if (!i.tg_acked_at) await stripButtons(i.tg_last_msgs || []);
    const sent = await sendAll(to, `<b>سند</b>\n${lines.join("\n")}`);
    if (sent.length) {
      await db.from("monitor_incidents").update({ tg_up_sent_at: new Date().toISOString() }).in("id", back.map((i: any) => i.id));
      ups = sent.length;
    }
  }
  return { alerts, due: due.length, ups };
}

Deno.serve(async (req) => {
  const { data: expected } = await db.rpc("get_app_secret", { p_key: "monitor_run_token" });
  const given = req.headers.get("x-monitor-token") ?? "";
  if (!expected || !same(given, expected)) return json({ error: "unauthorized" }, 401);
  const input = await req.json().catch(() => ({}));

  if (input?.test_email) {
    const { data: s } = await db.from("monitor_settings").select("alert_emails").eq("id", 1).single();
    const r = await sendEmail(s?.alert_emails || [], "سند · رسالة تجربة", [{ kind: "info", text: "هذي رسالة تجربة من سند. لو وصلتك، التحذيرات بتوصلك هنا لما يطيح أي نظام." }]);
    return json({ ok: true, test: r });
  }
  if (input?.test_telegram) return json({ ok: true, telegram: await telegramStep(true) });

  const { data: targets, error } = await db.from("monitor_targets").select("*").eq("active", true);
  if (error) return json({ error: error.message }, 500);
  const results = await Promise.all((targets || []).map(check));
  const { data, error: e2 } = await db.rpc("monitor_record", { p: results });
  if (e2) return json({ error: e2.message }, 500);
  let email = null;
  if (data?.changes?.length) {
    const down = data.changes.filter((c: any) => c.kind === "down");
    const subject = down.length ? `سند · عطل: ${down.map((c: any) => c.name).join("، ")}` : `سند · رجع يشتغل: ${data.changes.map((c: any) => c.name).join("، ")}`;
    email = await sendEmail(data.emails || [], subject, data.changes);
  }
  let telegram = null;
  try { telegram = await telegramStep(); } catch (e) { telegram = { error: String(e) }; console.error("telegram", e); }
  return json({ ok: true, recorded: data?.recorded, changes: data?.changes, email, telegram });
});

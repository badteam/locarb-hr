import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import TEXTS from "./texts.json" with { type: "json" };

// Sends phone notifications (Web Push) for new rows in public.notifications.
// Called by the notifications_push trigger with {"ids": [...]} and x-push-token (private.app_secrets 'push_token').
// Each phone gets the text in its owner's language (texts.json = the nk_ keys of src/lib/i18n.jsx).
// Dead subscriptions (404/410) are removed.
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const T = TEXTS as Record<string, Record<string, string>>;
const BODY_KEY: Record<string, string> = {
  doc_expiring: "nk_doc_expiring_b", doc_expired: "nk_doc_expired_b", missed_no_punch: "nk_missed_no_punch_b", missed_no_checkout: "nk_missed_no_checkout_b",
  leave_approved: "nk_leave_b", leave_rejected: "nk_leave_b", notice_issued: "nk_notice_issued_b", payslip_ready: "nk_payslip_ready_b",
  doc_approved: "nk_doc_review_b", doc_missing: "nk_doc_review_b", doc_rejected: "nk_doc_review_b", photo_approved: "nk_doc_review_b", photo_rejected: "nk_doc_review_b",
  roster_published: "nk_roster_published_b", roster_changed: "nk_roster_changed_b", shift_soon: "nk_shift_soon_b", shift_late: "nk_shift_late_b", shift_out: "nk_shift_out_b",
  cv_request: "nk_cv_request_b", photo_request: "nk_photo_request_b", skills_request: "nk_skills_request_b",
};
const fill = (s: string, p: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k) => String(p?.[k] ?? ""));
const pick = (k: string, lang: string) => T[k]?.[lang] ?? T[k]?.ar;

function text(r: any): { title: string; body: string } {
  const lang = r.params?.ui_lang || r.lang || "ar"; // ui_lang: a notification that must reach the person in another language than their app's (skills form)
  const p = { ...(r.params || {}) };
  if (lang !== "ar" && p.branch_en) p.branch = p.branch_en;
  if (r.kind === "message") return { title: (pick("nk_message", lang) ?? "LoCarb") + (p.from ? " · " + p.from : ""), body: p.tr?.[lang] || p.text || r.body || "" };
  const title = r.kind ? pick("nk_" + r.kind, lang) : null;
  if (!title) return { title: r.title || "LoCarb", body: r.body || "" };
  const bk = BODY_KEY[r.kind];
  const body = bk && pick(bk, lang) ? fill(pick(bk, lang)!, p) : (p.text || r.body || "");
  return { title, body };
}

let configured = false;
async function setup() {
  if (configured) return true;
  const get = async (k: string) => (await db.rpc("get_app_secret", { p_key: k })).data as string | null;
  let [pub, priv] = await Promise.all([get("vapid_public"), get("vapid_private")]);
  if (!pub || !priv) {
    // first run: make the key pair here and keep it in the database (it is never shown anywhere)
    const k = webpush.generateVAPIDKeys();
    await db.rpc("ensure_vapid", { p_pub: k.publicKey, p_priv: k.privateKey });
    [pub, priv] = await Promise.all([get("vapid_public"), get("vapid_private")]);
    if (!pub || !priv) return false;
  }
  webpush.setVapidDetails("mailto:badteam@gmail.com", pub, priv);
  configured = true;
  return true;
}

function same(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const tok = (await db.rpc("get_app_secret", { p_key: "push_token" })).data as string | null;
  if (!tok || !same(req.headers.get("x-push-token") ?? "", tok)) return json({ error: "forbidden" }, 403);
  const { ids, test_endpoint, setup: doSetup } = await req.json().catch(() => ({}));
  if (!(await setup())) return json({ error: "vapid not configured" }, 500);
  if (doSetup) return json({ ok: true });

  // support check: encrypt + send to a given endpoint without touching any subscription
  if (test_endpoint) {
    try { await webpush.sendNotification(test_endpoint, JSON.stringify({ title: "test" }), { TTL: 60 }); return json({ ok: true }); }
    catch (e) { return json({ ok: false, status: (e as any).statusCode ?? null, error: String((e as Error).message).slice(0, 200) }); }
  }
  if (!Array.isArray(ids) || !ids.length) return json({ sent: 0 });

  const { data: targets, error } = await db.rpc("push_targets", { p_ids: ids.slice(0, 500) });
  if (error) return json({ error: error.message }, 500);
  let sent = 0, failed = 0;
  await Promise.all((targets || []).map(async (r: any) => {
    const { title, body } = text(r);
    const payload = JSON.stringify({ title, body: String(body).slice(0, 400), link: r.link || "/", id: r.notification_id, lang: r.params?.ui_lang || r.lang, dir: (r.params?.ui_lang || r.lang) === "ar" ? "rtl" : "ltr", tag: r.kind === "message" ? undefined : r.kind || undefined });
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload, { TTL: 6 * 3600, urgency: "high" });
      sent++;
      await db.rpc("push_result", { p_sub: r.subscription_id, p_ok: true, p_gone: false });
    } catch (e) {
      failed++;
      const code = (e as any).statusCode;
      await db.rpc("push_result", { p_sub: r.subscription_id, p_ok: false, p_gone: code === 404 || code === 410 });
    }
  }));
  return json({ sent, failed });
});

// subs-tap: the subscriptions system pays through LoCarb's MAIN Tap account, the one the vacuum shop uses, without holding its key.
// Badr, 29 Dec 2026 (call): one Tap account and one key for everything, the main one. The key stays where it is
// (private.vacuum_secrets.tap_secret_key), is read here on the server only, and is never answered, logged or copied. Change it in one place, both follow.
// The other way round of hr-wa-relay in locarb-system, where HR sends WhatsApp without holding that key.
//
//   POST  header x-subs-token   (its SHA-256 is private.app_secrets.subs_tap_token_sha; the token itself is only in locarb-system's private_settings)
//   { op:'create', lang, charge:{…} }  → a new payment of a subscription, on our own return addresses only
//   { op:'get', id }                   → one payment, only if it belongs to a subscription (a vacuum order is refused)
//   { op:'refund', entry, charge_id, amount, reason } → through our server's fixed address (tools/tap-relay): Tap takes refunds from nowhere else
//   →  { status, body, sent }  what Tap answered. sent:false = Tap certainly never got it
// Off = no subs_tap_token_sha: every call is refused.
import postgres from "npm:postgres@3.4.4";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 3, prepare: false });
const TAP = "https://api.tap.company/v2";
const HOOK = "https://ismnxzvywbhboxgiiuqh.supabase.co/functions/v1/tap?webhook=1";
const HOSTS = ["locarbkw.com", "www.locarbkw.com", "app.locarbkw.com", "locarb-admin.pages.dev"];
const MAX_KWD = 1500;
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const no = (why: string, s = 400) => j({ error: why, sent: false }, s);
const str = (v: unknown, n: number) => String(v ?? "").slice(0, n);

async function sha(s: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join(""); }
let CONF: any = null;
async function conf() {
  if (CONF && Date.now() - CONF.at < 30000) return CONF;
  const rows = await sql`select key, value from private.app_secrets where key in ('subs_tap_token_sha', 'tap_relay_url', 'tap_relay_token')
    union all select key, value from private.vacuum_secrets where key = 'tap_secret_key'`;
  const v = (k: string) => String(rows.find((r: any) => r.key === k)?.value || "").trim();
  CONF = { token: v("subs_tap_token_sha").toLowerCase(), key: v("tap_secret_key"), relay: v("tap_relay_url").replace(/\/+$/, ""), relayToken: v("tap_relay_token"), at: Date.now() };
  return CONF;
}
async function call(url: string, init: RequestInit, ms: number) {
  try {
    const r = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(ms) }); const body = await r.json().catch(() => null);
    if (r.headers.get("x-relay-error")) return { status: 0, body: { relay: body?.relay_error ?? null }, sent: body?.sent !== false };
    return { status: r.status, body, sent: true };
  } catch (e) { return { status: 0, body: { network: (e as Error)?.name || "error" }, sent: true } }
}
// a payment of the subscriptions system: made below, so its order and its subscription are the same number
const ours = (c: any) => /^\d{1,9}$/.test(String(c?.metadata?.sub ?? "")) && String(c?.reference?.order ?? "") === String(c.metadata.sub) && !c?.metadata?.vac_order;

// only these fields go to Tap, whatever was sent
function build(c: any) {
  const amount = Number(c?.amount), sub = String(c?.metadata?.sub ?? ""), src = String(c?.source?.id ?? ""), phone = Number(c?.customer?.phone?.number);
  if (!(amount > 0 && amount <= MAX_KWD) || Math.abs(amount * 1000 - Math.round(amount * 1000)) > 1e-6) return "amount";
  if (!/^\d{1,9}$/.test(sub) || String(c?.reference?.order ?? "") !== sub) return "sub";
  if (!/^src_[A-Za-z0-9_.]{2,40}$/.test(src)) return "source";
  let back: URL; try { back = new URL(String(c?.redirect?.url)); } catch { return "redirect"; }
  if (back.protocol !== "https:" || back.port || back.username || !HOSTS.includes(back.hostname)) return "redirect";
  if (!Number.isInteger(phone) || phone <= 0) return "phone";
  const idem = str(c.reference?.idempotent, 120);
  return {
    amount, currency: "KWD", customer_initiated: true, threeDSecure: true, save_card: false, description: str(c.description, 120),
    metadata: { sub, method: str(c.metadata?.method, 20) }, reference: { transaction: str(c.reference?.transaction, 60), order: sub, ...(idem ? { idempotent: idem } : {}) },
    customer: { first_name: str(c.customer?.first_name, 40) || "LoCarb", last_name: str(c.customer?.last_name, 40) || "LoCarb", email: str(c.customer?.email, 120), phone: { country_code: 965, number: phone } },
    source: { id: src }, post: { url: HOOK }, redirect: { url: back.href },
  };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return no("method", 405);
  try {
    const c = await conf(), given = req.headers.get("x-subs-token") || "";
    if (!/^[0-9a-f]{64}$/.test(c.token) || given.length < 32 || (await sha(given)) !== c.token) return no("forbidden", 403);
    if (!/^sk_live_/.test(c.key)) return no("no live key", 503);
    const b = await req.json().catch(() => ({})), H = { Authorization: "Bearer " + c.key, "Content-Type": "application/json", accept: "application/json" };
    const read = (id: string) => call(`${TAP}/charges/${id}`, { headers: H }, 12000);

    if (b.op === "create") {
      const body = build(b.charge); if (typeof body === "string") return no(body);
      const r = await call(TAP + "/charges", { method: "POST", headers: { ...H, lang_code: b.lang === "en" ? "en" : "ar" }, body: JSON.stringify(body) }, 15000);
      if (r.status !== 200) console.error("subs-tap create", r.status, String(r.body?.errors?.[0]?.code || r.body?.network || ""));
      return j(r);
    }
    if (b.op === "get" || b.op === "refund") {
      const id = String(b.op === "get" ? b.id : b.charge_id); if (!/^chg_LV[A-Za-z0-9]{1,70}$/.test(id)) return no("charge");
      const r = await read(id);
      if (r.status === 200 && !ours(r.body)) return no("not a subscription payment", 404);
      if (b.op === "get") return j(r);
      if (r.status !== 200) return j({ ...r, sent: false });
      const amount = Number(b.amount), entry = String(b.entry ?? "");
      if (!/^\d{1,10}$/.test(entry)) return no("entry");
      if (!(amount > 0 && amount <= Number(r.body.amount) + 1e-9) || String(r.body.currency) !== "KWD") return no("amount");
      if (!/^https:\/\//.test(c.relay) || !c.relayToken) return no("relay is off", 503);
      // one reference for each refund line of ours, for ever: the server and Tap refuse the same one twice, so a second press can't pay twice
      const ref = "lc-refund-5b5-" + entry.padStart(10, "0");
      const x = await call(c.relay + "/v2/refunds", { method: "POST", headers: { ...H, "x-relay-token": c.relayToken }, body: JSON.stringify({ charge_id: id, amount, currency: "KWD", reason: str(b.reason, 200) || "requested_by_customer", reference: { merchant: ref, idempotent: ref } }) }, 35000);
      return j(x);
    }
    return no("op");
  } catch (e) { console.error("subs-tap", (e as Error)?.name || "error"); return no("server", 500); }
});

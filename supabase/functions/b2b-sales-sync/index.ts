import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// b2b-sales-sync (20 Dec 2026): reads the branches' sales from B2B MERX (Odoo 15, locarb.saasmerx.com) after the move
// from Foodics on 17 Dec 2026, and stores them per branch, Kuwait day and channel with public.b2b_apply().
// 22 Dec 2026: also reads the dishes sold (pos.order.line) into b2b_product_sales with public.b2b_apply_products(), which the
// protein and usage alerts need. Requires supabase/migrations/20261222_alerts_from_b2b.sql to be applied first.
// Read-only in B2B: search_read on pos.order and pos.order.line. Nothing is written to B2B.
// Who may call it: pg_cron (x-cron-token = app secret 'b2b_sync_token'), or the owner from the portal Settings page (JWT).
// B2B login + API key: app secrets 'b2b_login' and 'b2b_api_key' (the owner pastes them in Settings; never returned).
// Body: {} = last 3 days + today; {"from":"2026-12-17"} = from that day; {"test":true} = only check the login.
const B2B = "https://locarb.saasmerx.com";
const B2B_DB = "locarb";
const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" } });
function same(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function secret(k: string) { const { data } = await db.rpc("get_app_secret", { p_key: k }); return (data as string | null) ?? ""; }

async function odoo(service: string, method: string, args: unknown[]) {
  const r = await fetch(`${B2B}/jsonrpc`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args } }) });
  if (!r.ok) throw new Error(`B2B رد ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`B2B: ${(j.error.data?.message || j.error.message || "خطأ").slice(0, 200)}`);
  return j.result;
}
const kwDate = (utc: string) => { const t = new Date(utc.replace(" ", "T") + "Z"); t.setUTCHours(t.getUTCHours() + 3); return t.toISOString().slice(0, 10); };
const kwToday = () => { const t = new Date(); t.setUTCHours(t.getUTCHours() + 3); return t.toISOString().slice(0, 10); };
const addDays = (d: string, n: number) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
function channel(o: any) {
  if (!o.is_grubtech) return "counter";
  const s = String(o.grubtech_order_source || "").toLowerCase();
  if (s.includes("talabat")) return "talabat";
  if (s.includes("keeta")) return "keeta";
  if (s.includes("deliveroo")) return "deliveroo";
  return "other_app";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json({ ok: true });
  // who is calling
  const cronExpected = await secret("b2b_sync_token");
  const cronGiven = req.headers.get("x-cron-token") ?? "";
  let allowed = !!cronExpected && same(cronGiven, cronExpected);
  if (!allowed && req.headers.get("authorization")) {
    const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get("authorization")! } } });
    const { data } = await user.rpc("app_settings_status");
    allowed = !!data; // only the owner gets a non-null answer
  }
  if (!allowed) return json({ error: "unauthorized" }, 401);
  const input = await req.json().catch(() => ({}));

  const login = await secret("b2b_login"), key = await secret("b2b_api_key");
  if (!login || !key) {
    await db.rpc("b2b_log", { p_ok: false, p_orders: 0, p_days: null, p_unknown: null, p_error: "no_key" });
    return json({ ok: false, error: "no_key" });
  }
  try {
    const uid = await odoo("common", "authenticate", [B2B_DB, login, key, {}]);
    if (!uid) {
      await db.rpc("b2b_log", { p_ok: false, p_orders: 0, p_days: null, p_unknown: null, p_error: "bad_key" });
      return json({ ok: false, error: "bad_key" });
    }
    if (input?.test) return json({ ok: true, test: true });
    const to = kwToday();
    let from = typeof input?.from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.from) ? input.from : addDays(to, -3);
    if (from < "2026-12-17") from = "2026-12-17";
    // Kuwait midnight of `from` = 21:00 UTC the day before
    const fromUtc = `${addDays(from, -1)} 21:00:00`;
    const orders: any[] = await odoo("object", "execute_kw", [B2B_DB, uid, key, "pos.order", "search_read",
      [[["date_order", ">=", fromUtc], ["state", "in", ["paid", "done", "invoiced"]]]],
      { fields: ["date_order", "amount_total", "config_id", "is_grubtech", "grubtech_order_source", "grubtech_cancel_source", "grubtech_original_order_id", "refunded_order_ids"], limit: 50000, order: "id asc" }]);
    // B2B books a cancelled app order as a negative counter order that points back to it.
    // We skip the cancelled order, so we must skip that refund too, or it is taken off twice.
    const origOf = (o: any) => (Array.isArray(o.grubtech_original_order_id) ? o.grubtech_original_order_id[0] : null) ?? (o.refunded_order_ids?.[0] ?? null);
    const origIds = [...new Set(orders.filter((o) => Number(o.amount_total) < 0).map(origOf).filter(Boolean))];
    const origs: any[] = origIds.length ? await odoo("object", "execute_kw", [B2B_DB, uid, key, "pos.order", "read", [origIds], { fields: ["grubtech_cancel_source"] }]) : [];
    const cancelled = new Set(origs.filter((o) => o.grubtech_cancel_source).map((o) => o.id));
    const agg: Record<string, any> = {};
    const kept = new Map<number, string>(); // order id -> "day|till"
    for (const o of orders) {
      if (o.grubtech_cancel_source) continue; // cancelled by the delivery app
      if (Number(o.amount_total) < 0 && cancelled.has(origOf(o))) continue; // its refund
      const d = kwDate(o.date_order), till = Array.isArray(o.config_id) ? String(o.config_id[1]) : "?", ch = channel(o);
      kept.set(o.id, `${d}|${till}`);
      const k = `${d}|${till}|${ch}`;
      const a = agg[k] ||= { d, till, ch, n: 0, net: 0, ref: 0 };
      const amt = Number(o.amount_total) || 0;
      if (amt >= 0) a.n++; else a.ref += -amt;
      a.net += amt;
    }
    const rows = Object.values(agg);
    const { data, error } = await db.rpc("b2b_apply", { p_rows: rows, p_from: from, p_to: to });
    if (error) throw new Error(`DB: ${error.message}`);
    // dishes: same orders as above, one compact line per day and till: day|till|product:qty:fils,...
    const ids = [...kept.keys()], names: Record<string, string> = {}, sold = new Map<string, Map<number, [number, number]>>();
    // 1 Jan 2027 (Badr): staff challenge. Counter orders only (hall, phone, car); delivery apps don't count.
    const counterIds = new Set(orders.filter((o) => channel(o) === "counter").map((o) => o.id));
    const chal = await db.from("staff_challenges").select("product_ids").eq("active", true).gte("ends_on", from);
    const chalPids = new Set<number>(((chal.data as any[]) ?? []).flatMap((c) => c.product_ids ?? []));
    const chalLines: { oid: number; pid: number; qty: number }[] = [];
    for (let i = 0; i < ids.length; i += 1000) {
      const lines: any[] = await odoo("object", "execute_kw", [B2B_DB, uid, key, "pos.order.line", "search_read",
        [[["order_id", "in", ids.slice(i, i + 1000)]]], { fields: ["order_id", "product_id", "qty", "price_subtotal_incl"], limit: 100000 }]);
      for (const l of lines) {
        if (!Array.isArray(l.product_id)) continue;
        const pid = l.product_id[0]; names[pid] = String(l.product_id[1]).replace(/^\[[^\]]*\]\s*/, "");
        const k = kept.get(l.order_id[0])!; const m = sold.get(k) ?? sold.set(k, new Map()).get(k)!;
        const v = m.get(pid) ?? [0, 0]; v[0] += Number(l.qty) || 0; v[1] += Math.round((Number(l.price_subtotal_incl) || 0) * 1000); m.set(pid, v);
        if (chalPids.has(pid) && counterIds.has(l.order_id[0])) chalLines.push({ oid: l.order_id[0], pid, qty: Number(l.qty) || 0 });
      }
    }
    let checkFils = 0; for (const m of sold.values()) for (const v of m.values()) checkFils += v[1];
    const dump = [...sold].map(([k, m]) => `${k}|` + [...m].map(([pid, v]) => `${pid}:${+v[0].toFixed(3)}:${v[1]}`).join(",")).join("\n");
    const prod = dump ? await db.rpc("b2b_apply_products", { p_dump: dump, p_names: names, p_from: from, p_to: to, p_check: checkFils / 1000 }) : { data: null, error: null };
    if (prod.error) throw new Error(`DB dishes: ${prod.error.message}`);
    // challenge counts per cashier: kept apart so a problem here never stops the sales sync
    let challenge: unknown = null;
    if (chalPids.size) {
      try {
        const oids = [...new Set(chalLines.map((x) => x.oid))], emp = new Map<number, [number, string] | null>();
        for (let i = 0; i < oids.length; i += 1000) {
          const rs: any[] = await odoo("object", "execute_kw", [B2B_DB, uid, key, "pos.order", "read", [oids.slice(i, i + 1000)], { fields: ["employee_id", "date_order"] }]);
          for (const r of rs) emp.set(r.id, Array.isArray(r.employee_id) ? [r.employee_id[0], String(r.employee_id[1])] : null);
        }
        const agg2: Record<string, any> = {};
        for (const x of chalLines) {
          const e = emp.get(x.oid); if (!e) continue;
          const d = kept.get(x.oid)!.split("|")[0], k = `${d}|${e[0]}|${x.pid}`;
          (agg2[k] ||= { d, bemp: e[0], bname: e[1], pid: x.pid, qty: 0 }).qty += x.qty;
        }
        const r2 = await db.rpc("b2b_apply_challenge", { p_rows: Object.values(agg2), p_from: from, p_to: to });
        challenge = r2.error ? { error: r2.error.message } : r2.data;
      } catch (e) { challenge = { error: String((e as Error).message || e).slice(0, 200) }; }
    }
    await db.rpc("b2b_log", { p_ok: true, p_orders: orders.length, p_days: `${from}..${to}`, p_unknown: (data as any)?.unknown_tills ?? null, p_error: null });
    return json({ ok: true, orders: orders.length, from, to, result: data, dishes: prod.data, challenge });
  } catch (e) {
    const msg = String((e as Error).message || e);
    await db.rpc("b2b_log", { p_ok: false, p_orders: 0, p_days: null, p_unknown: null, p_error: msg });
    return json({ ok: false, error: msg }, 500);
  }
});

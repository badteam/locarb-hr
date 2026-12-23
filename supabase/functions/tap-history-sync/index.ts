// tap-history-sync: READ-ONLY pull of Tap charges into private.tap_charges (for valuation / reports).
// Auth: x-monitor-token (private.app_secrets.monitor_run_token). Never calls any Tap write endpoint.
// v2 (Dec, NOT LIVE until Badr's yes): goes out through our own server (tools/tap-relay) while private.app_secrets has
//   'tap_relay_url' + 'tap_relay_token', because Tap answers this list only for approved addresses.
// Body: { months: ["2025-01", ...], slots?: [...] }  -> scans each slot x month in parallel, 120s budget.
import postgres from "npm:postgres@3.4.4";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 4, prepare: false });
const TAP = "https://api.tap.company/v2";
const ALL = ["68020531", "68020530", "897543"];
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const KEYS = new Map<string, string | null>();
async function key(slot: string) {
  if (!KEYS.has(slot)) { const r = await sql`select public.tap_service_secret(${slot}) as k`; KEYS.set(slot, r[0]?.k || null); }
  return KEYS.get(slot);
}
async function list(slot: string, body: unknown) {
  const k = await key(slot); if (!k) return { ok: false, status: 0, data: null as any };
  const rows = await sql`select key, value from private.app_secrets where key in ('tap_relay_url', 'tap_relay_token')`;
  const v = (n: string) => String(rows.find((r: any) => r.key === n)?.value || "").trim();
  const via = /^https:\/\//.test(v("tap_relay_url")) && v("tap_relay_token") ? v("tap_relay_url").replace(/\/+$/, "") + "/v2" : "";
  const headers: Record<string, string> = { Authorization: "Bearer " + k, "Content-Type": "application/json", accept: "application/json" };
  if (via) headers["x-relay-token"] = v("tap_relay_token");
  for (let t = 0; t < 3; t++) {
    const res = await fetch((via || TAP) + "/charges/list", { method: "POST", headers, redirect: "error", body: JSON.stringify(body) });
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 1500 * (t + 1))); continue; }
    let data: any = null; try { data = await res.json(); } catch { /* */ }
    return { ok: res.ok, status: res.status, data };
  }
  return { ok: false, status: 429, data: null as any };
}
function row(slot: string, c: any) {
  const ph = c?.customer?.phone;
  const ts = c?.transaction?.created ? new Date(Number(c.transaction.created)).toISOString() : null;
  return {
    charge_id: c.id, slot, status: c.status || null, amount: c.amount ?? null, currency: c.currency || null,
    refunded: c.amount_refunded ?? null, charged_at: ts,
    customer_name: [c.customer?.first_name, c.customer?.last_name].filter(Boolean).join(" ") || null,
    customer_phone: ph ? `${ph.country_code || ""}${ph.number || ""}` : null,
    method: c.source?.payment_method || c.source?.payment_type || c.card?.brand || null,
    description: c.description ? String(c.description).slice(0, 300) : null,
    receipt: c.receipt?.id || null, order_ref: c.reference?.order || c.reference?.transaction || null,
    raw_fee: null,
  };
}
Deno.serve(async (req) => {
  try {
    const tok = req.headers.get("x-monitor-token") || "";
    const ok = await sql`select 1 from private.app_secrets where key='monitor_run_token' and value=${tok}`;
    if (!tok || !ok.length) return j({ error: "forbidden" }, 403);
    const b = await req.json().catch(() => ({}));
    const months: string[] = (b.months || []).filter((m: string) => /^\d{4}-\d{2}$/.test(m)).slice(0, 12);
    const slots: string[] = (b.slots || ALL).filter((s: string) => ALL.includes(s));
    if (!months.length) return j({ error: "months required" }, 400);
    const t0 = Date.now(), BUDGET = 120000;
    const scan = async (slot: string, m: string) => {
      const [y, mo] = m.split("-").map(Number);
      // Kuwait month boundaries (UTC+3)
      const from = Date.UTC(y, mo - 1, 1) - 3 * 3600000, to = Date.UTC(y, mo, 1) - 3 * 3600000 - 1;
      let after: string | undefined, pages = 0, n = 0, done = false, err: string | null = null;
      while (Date.now() - t0 < BUDGET && pages < 200) {
        const body: any = { period: { date: { from, to } }, limit: 50 }; if (after) body.starting_after = after;
        const r = await list(slot, body); pages++;
        if (!r.ok) { err = "tap " + r.status + " " + JSON.stringify(r.data?.errors || "").slice(0, 150); break; }
        const cs = r.data?.charges || [];
        const rows = cs.filter((c: any) => c?.id).map((c: any) => row(slot, c));
        if (rows.length) {
          await sql`insert into private.tap_charges ${sql(rows)} on conflict (charge_id) do update set status=excluded.status, refunded=excluded.refunded, synced_at=now()`;
          n += rows.length;
        }
        if (!r.data?.has_more || !cs.length) { done = true; break; }
        after = cs[cs.length - 1].id;
      }
      await sql`insert into private.tap_sync_log (slot, from_ts, to_ts, rows, pages, note) values (${slot}, ${new Date(from)}, ${new Date(to)}, ${n}, ${pages}, ${err || (done ? "done" : "partial")})`;
      return { slot, month: m, rows: n, pages, done, err };
    };
    const jobs: Promise<any>[] = [];
    for (const s of slots) for (const m of months) jobs.push(scan(s, m));
    const out = await Promise.all(jobs);
    return j({ ok: true, ms: Date.now() - t0, out });
  } catch (e) {
    return j({ error: String((e as Error).message || e).slice(0, 300) }, 500);
  }
});

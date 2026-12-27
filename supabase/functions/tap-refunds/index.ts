// tap-refunds: customer service (perm 'refunds') or owners request; an owner approves. Owner's own request runs right away from the page.
// Actions: list | lookup | request | approve | reject
// Money moves on "approve", pressed by an owner, or on a staff member's own "request" while refund_direct is on (v12).
// v6 (7 Dec): phone lookup is parallel (all accounts x 3 months at once), secrets cached, 40s budget.
// v8 (12 Dec): v7's type "1" made Tap return nothing — removed. Kept: every hit is checked against the
//   window by its own date, so a window never returns newer charges again; a page fully older than the window stops the scan.
// v9 (14 Dec): Tap's /charges/list answers 403 "2108 Access denied" since 9–12 Dec, so the live scan found nothing.
//   Phone lookup now reads our own copy (private.tap_charges, full history) first, then asks Tap live only for the days
//   after the last copy. When Tap refuses, the page says so instead of a silent "ما لقيت". "Older" keeps the live scan
//   for anything before our copy starts. findCharge falls back to our copy when Tap can't fetch the charge.
// v11 (16 Dec): earlier refunds are read from Tap's refunds.refund[] (the old amount_refunded field does not exist), so
//   the page shows «انرجع منها قبل» and a request can't exceed what is left; Tap's reply is saved in `error` when a refund
//   is not confirmed, so we can see why.
// v12 (23 Dec, Badr «نزّلها»): staff with perm 'refunds' refund by themselves while private.app_secrets 'refund_direct' = 'on'; the owners get
//   an alert with who, the customer and the amount. Any other value: a request waits for an owner, as before.
// v13 (23 Dec, Badr «نزّله»): the list of charges goes out through our own server (tools/tap-relay), because Tap
//   answers it only for approved addresses. On while private.app_secrets has 'tap_relay_url' + 'tap_relay_token'; without
//   them it asks Tap directly, as before. Only the list goes that way: refunds and single charges still go straight to Tap.
//   A finished live search is saved in our copy, so the next one asks only for the newest days. Tap stamps `created` three
//   hours ahead, so the search ends 4 hours after now (it used to miss payments of the last 3 hours).
// v14 (28 Dec, Badr «نزّله»): each Tap account keeps its own last day of the copy. The notice shows the date of the account Tap
//   refuses, and once Tap opens an account the live search starts from that account's own last day.
// v15 (29 Dec): since 26 Dec Tap refuses refunds too (2108) from any address but our server's, so while private.app_secrets
//   'tap_relay_refunds' = 'on' refunds and single reads go through the relay as well. A refund is sent once and never
//   falls back to the direct way. Tap's own 401/403 refusal, or a relay that never sent it, is 'failed' with a clear
//   message instead of a row stuck on 'processing'. check_refund also settles a row without a refund number, from the
//   refunds Tap itself lists on the charge.
import postgres from "npm:postgres@3.4.4";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 4, prepare: false });
const admin = createClient(SB_URL, SR, { auth: { persistSession: false } });
const SLOTS = ["68020531", "68020530", "897543", "extra"];
const TAP = "https://api.tap.company/v2";
const LABEL: Record<string, string> = { "68020531": "حساب 68020531", "68020530": "حساب 68020530", "897543": "حساب 897543", "extra": "حساب احتياط" };
const PAID = ["CAPTURED", "REFUNDED", "PARTIALLY_REFUNDED"];
const DENIED_MSG = "Tap رافض البحث في العمليات حالياً (خطأ 2108). النتائج من نسختنا المحفوظة لين ";
async function historyFor(chargeIds: string[], digits: string | null) {
  return await sql`select id, charge_id, amount, reason, status, requested_by_name, requested_at, decided_by_name, decided_at, decision_note, tap_status, error
    from private.tap_refunds where charge_id = any(${chargeIds}) ${digits ? sql`or right(regexp_replace(coalesce(customer_phone,''),'[^0-9]','','g'),8) = ${digits}` : sql``}
    order by requested_at desc limit 50`;
}
const cors = {
  "Access-Control-Allow-Origin": "https://locarbkw.com",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const SEC = new Map<string, { k: string | null; at: number }>();
async function secret(slot: string): Promise<string | null> {
  const c = SEC.get(slot);
  if (c && Date.now() - c.at < 60000) return c.k;
  const r = await sql`select public.tap_service_secret(${slot}) as k`;
  const k = r[0]?.k || null;
  SEC.set(slot, { k, at: Date.now() });
  return k;
}
type TapReply = { ok: boolean; status: number; data: any; sent?: boolean };
// sent: false = Tap certainly never got the request.
async function tap(slot: string, path: string, method = "GET", body?: unknown): Promise<TapReply> {
  const k = await secret(slot);
  if (!k) return { ok: false, status: 0, data: null, sent: false };
  const via = await relay();
  if (via.url && via.refunds) {
    const r = await viaRelay(via, k, path, method, body);
    if (method !== "GET" || r.status !== 0) return r;            // only a read may try the direct way after the relay
  }
  const res = await fetch(TAP + path, {
    method, headers: { Authorization: "Bearer " + k, "Content-Type": "application/json", accept: "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data: any = null; try { data = await res.json(); } catch { /* ignore */ }
  return { ok: res.ok, status: res.status, data };
}
// Our server's fixed address: the list of charges, and with 'tap_relay_refunds' = 'on' also refunds and single reads.
let RELAY: { url: string; token: string; refunds: boolean; at: number } | null = null;
async function relay() {
  if (RELAY && Date.now() - RELAY.at < 60000) return RELAY;
  const rows = await sql`select key, value from private.app_secrets where key in ('tap_relay_url', 'tap_relay_token', 'tap_relay_refunds')`;
  const v = (k: string) => String(rows.find((r: any) => r.key === k)?.value || "").trim();
  const url = v("tap_relay_url").replace(/\/+$/, "");
  RELAY = { url: /^https:\/\//.test(url) && v("tap_relay_token") ? url : "", token: v("tap_relay_token"), refunds: v("tap_relay_refunds") === "on", at: Date.now() };
  return RELAY;
}
async function viaRelay(via: { url: string; token: string }, k: string, path: string, method: string, body?: unknown): Promise<TapReply> {
  try {
    const res = await fetch(via.url + "/v2" + path, {
      method, redirect: "error", signal: AbortSignal.timeout(35000), body: body ? JSON.stringify(body) : undefined,
      headers: { Authorization: "Bearer " + k, "x-relay-token": via.token, "Content-Type": "application/json", accept: "application/json" },
    });
    const data = await res.json().catch(() => null);
    // Not Tap's answer: our relay refused, or something in front of it did.
    if (res.headers.get("x-relay-error")) return { ok: false, status: 0, data: { relay: res.status, why: data?.relay_error ?? null }, sent: data?.sent !== false };
    if (data === null) return { ok: false, status: 0, data: { relay: res.status, why: null } };
    return { ok: res.ok, status: res.status, data };
  } catch (e) { return { ok: false, status: 0, data: { network: (e as Error)?.name || "error" } }; }
}
async function tapList(slot: string, body: unknown): Promise<TapReply> {
  try {
    const via = await relay();
    if (!via.url) return await tap(slot, "/charges/list", "POST", body);
    const k = await secret(slot);
    if (!k) return { ok: false, status: 0, data: null };
    return await viaRelay(via, k, "/charges/list", "POST", body);
  } catch (e) { return { ok: false, status: 0, data: { network: (e as Error)?.name || "error" } }; }
}
// Tap answers 400/1249 when a period simply has no charges.
const isEmpty = (r: { ok: boolean; data: any }) => !r.ok && (r.data?.errors || []).some((e: any) => String(e?.code) === "1249");
function copyRow(slot: string, c: any, at: Date) {
  const s = slim(slot, c);
  return { charge_id: s.charge_id, slot, status: s.status || null, amount: s.amount ?? null, currency: s.currency || null, refunded: s.refunded ?? null,
    charged_at: s.at, customer_name: s.name, customer_phone: s.phone, method: s.method, description: s.description ? String(s.description).slice(0, 300) : null,
    receipt: s.receipt, order_ref: s.order_ref, synced_at: at };
}
async function saveCopy(rows: any[]) {
  await sql.begin(async (tx) => {
    for (let i = 0; i < rows.length; i += 500) {
      await tx`insert into private.tap_charges ${tx(rows.slice(i, i + 500))} on conflict (charge_id) do update
        set status = excluded.status, refunded = coalesce(excluded.refunded, private.tap_charges.refunded), synced_at = excluded.synced_at`;
    }
  });
}
function refundOutcome(row: any, r: TapReply, expectedId?: string) {
  const d = r.data;
  const valid = typeof d?.id === "string" && /^re_[A-Za-z0-9_-]+$/.test(d.id) &&
    (!expectedId || d.id === expectedId) && d.charge_id === row.charge_id &&
    d.amount != null && Number(d.amount) === Number(row.amount) &&
    String(d.currency).toUpperCase() === String(row.currency).toUpperCase();
  const tag = String(d?.status || "").toUpperCase();
  const tapStatus = valid && /^[A-Z_]{1,32}$/.test(tag) ? tag : "UNKNOWN";
  let status = "processing";
  if (valid && r.ok && tapStatus === "REFUNDED") status = "done";
  if (valid && r.ok && ["DECLINED","FAILED","RESTRICTED","REJECTED","CANCELED","CANCELLED"].includes(tapStatus)) status = "failed";
  // Certain that no refund was made: Tap's own error answer to who is asking, or a request that never left us.
  if (!expectedId && r.sent === false) return { status: "failed", refundId: null, tapStatus: "NOT_SENT" };
  if (!expectedId && !d?.id && (r.status === 401 || r.status === 403) && d?.errors?.[0]?.code) return { status: "failed", refundId: null, tapStatus: "REFUSED" };
  return { status, refundId: valid ? d.id : null, tapStatus };
}
const isDenied = (r: { ok: boolean; status: number; data: any }) =>
  !r.ok && (r.status === 401 || r.status === 403 || /2108|access denied/i.test(JSON.stringify(r.data || "")));
// Earlier refunds on a charge: Tap lists them in refunds.refund[]; failed/declined ones don't count.
function refundedOf(c: any) {
  const list = c?.refunds?.refund;
  if (Array.isArray(list) && list.length) {
    return list.filter((x: any) => !/FAIL|DECLIN|CANCEL|RESTRICT|REJECT/i.test(String(x?.status || "")))
      .reduce((a: number, x: any) => a + Number(x?.amount || 0), 0);
  }
  return c?.amount_refunded ?? c?.refunded ?? null;
}
function slim(slot: string, c: any) {
  const ph = c?.customer?.phone;
  return {
    slot, charge_id: c.id, amount: c.amount, currency: c.currency, status: c.status,
    at: c.transaction?.created ? new Date(Number(c.transaction.created)).toISOString() : null,
    name: [c.customer?.first_name, c.customer?.last_name].filter(Boolean).join(" ") || null,
    phone: ph ? `${ph.country_code || ""}${ph.number || ""}` : null,
    description: c.description || null, refunded: refundedOf(c),
    method: c.source?.payment_method || c.source?.payment_type || c.card?.brand || null,
    card: c.card?.last_four ? `${c.card?.brand || ""} ••${c.card.last_four}` : null,
    receipt: c.receipt?.id || null, order_ref: c.reference?.order || c.reference?.transaction || null,
    email: c.customer?.email || null, account: LABEL[slot] || slot,
  };
}
// Our own copy. "refunded" = what Tap had + refunds we sent since (done/processing), so a request can't exceed the charge.
function fromCopy(r: any) {
  const refunded = Math.max(Number(r.refunded || 0), Number(r.our_refunds || 0));
  return {
    slot: r.slot, charge_id: r.charge_id, amount: Number(r.amount), currency: r.currency || "KWD", status: r.status,
    at: r.charged_at ? new Date(r.charged_at).toISOString() : null, name: r.customer_name || null, phone: r.customer_phone || null,
    description: r.description || null, refunded: refunded || null, method: r.method || null, card: null,
    receipt: r.receipt || null, order_ref: r.order_ref || null, email: null, account: LABEL[r.slot] || r.slot, from_copy: true,
  };
}
const copyCols = sql`c.slot, c.charge_id, c.amount, c.currency, c.status, c.refunded, c.charged_at, c.customer_name, c.customer_phone,
  c.method, c.description, c.receipt, c.order_ref,
  (select coalesce(sum(t.amount),0) from private.tap_refunds t where t.charge_id = c.charge_id and t.status in ('done','processing')) as our_refunds`;
async function findCharge(chargeId: string) {
  const all = await Promise.all(SLOTS.map((s) => tap(s, "/charges/" + encodeURIComponent(chargeId)).then((r) => (r.ok && r.data?.id ? slim(s, r.data) : null))));
  const live = all.find(Boolean);
  if (live) return live;
  const r = (await sql`select ${copyCols} from private.tap_charges c where c.charge_id = ${chargeId} limit 1`)[0];
  return r ? fromCopy(r) : null;
}
async function notifyOwners(title: string, body: string) {
  try { await sql`select private.notify_perm('owner', ${title}, ${body}, '/my/refunds/')`; } catch { /* best effort */ }
}

// Every owner hears of a refund with who made it, the customer and the amount; Badr's opens the compact portal. Not the person who did it.
async function refundNews(outcome: string, row: any, by: string, byUser: string) {
  const [title, did] = outcome === "done" ? ["استرجاع فلوس", "رجّع"] : outcome === "failed" ? ["استرجاع ما مشى", "حاول يرجّع"] : ["استرجاع ينتظر تأكيد Tap", "طلب يرجّع"];
  const body = `${by} ${did} ${Number(row.amount).toFixed(3)} د.ك للزبون ${row.customer_name || row.customer_phone || row.charge_id}. السبب: ${row.reason}`;
  try {
    await sql`insert into notifications(employee_id, title, body, link)
      select e.id, ${title}, ${body}, case when s.value is null then '/my/refunds/' else '/my/m/#moves' end
      from employees e left join private.app_secrets s on s.key = 'approval_notify_employee' and s.value = e.id::text
      where e.active and e.app_role = 'admin' and e.user_id is distinct from ${byUser}`;
  } catch { /* best effort */ }
}
const refundDirect = async () => (await sql`select 1 from private.app_secrets where key = 'refund_direct' and value = 'on'`).length > 0;
// Sends one claimed ('processing') row to Tap, once.
async function sendRefund(row: any, by: string, byUser: string) {
  const id = String(row.id);
  // Refunded meanwhile from Tap's own dashboard or by another request? Then this one must not go.
  const now = await tap(row.slot, "/charges/" + encodeURIComponent(row.charge_id)).catch(() => null);
  if (now?.ok && now.data?.id === row.charge_id && Number(row.amount) > Number(now.data.amount) - Number(refundedOf(now.data) || 0) + 1e-9) {
    await sql`update private.tap_refunds set status='failed', tap_status='ALREADY_REFUNDED', error=${JSON.stringify({ refunded: refundedOf(now.data) })} where id=${id} and status='processing'`;
    await refundNews("failed", row, row.requested_by_name || by, byUser);
    return { ok: false, outcome: "failed", tap_status: "ALREADY_REFUNDED" };
  }
  const r = await tap(row.slot, "/refunds", "POST", {
    charge_id: row.charge_id, amount: Number(row.amount), currency: row.currency, reason: String(row.reason).slice(0, 255),
    reference: { merchant: "lc-refund-" + id.slice(0, 8), idempotent: "lc-refund-" + id },
    metadata: { requested_by: row.requested_by_name, approved_by: by },
  }).catch((e): TapReply => ({ ok: false, status: 0, data: { network_error: String((e as Error)?.message || e).slice(0, 200) } }));
  const result = refundOutcome(row, r);
  const reply = result.status === "done" ? null : JSON.stringify({ http: r.status, tap: r.data ?? null }).slice(0, 1500);
  await sql`update private.tap_refunds set status=${result.status}, tap_refund_id=${result.refundId}, tap_status=${result.tapStatus},
    error=${reply} where id=${id} and status='processing'`;
  await refundNews(result.status, row, row.requested_by_name || by, byUser);
  return { ok: result.status === "done", outcome: result.status, tap_status: result.tapStatus };
}
// A row with no refund number: Tap lists the refunds of a charge on the charge itself. Ours is the one that no other row of
// ours has. None there = it was never made: at once when Tap had answered 401/403, else only a day after sending.
async function settleFromCharge(row: any) {
  let c: any = null;
  for (const s of [row.slot, ...SLOTS.filter((x) => x !== row.slot)]) {
    const r = await tap(s, "/charges/" + encodeURIComponent(row.charge_id)).catch(() => null);
    if (r?.ok && r.data?.id === row.charge_id) { c = r.data; break; }
  }
  const waiting = { ok: false, outcome: "processing", tap_status: "UNKNOWN" };
  if (!c) return { ...waiting, error: "Tap ما رد على قراءة الدفعة. جرّب بعد شوي." };
  const known = (await sql`select tap_refund_id from private.tap_refunds where charge_id=${row.charge_id} and tap_refund_id is not null`).map((x: any) => x.tap_refund_id);
  const others = (Array.isArray(c.refunds?.refund) ? c.refunds.refund : []).filter((x: any) => !known.includes(x?.id));
  const save = async (status: string, refundId: string | null, tag: string, error: string | null) => {
    await sql`update private.tap_refunds set status=${status}, tap_refund_id=${refundId}, tap_status=${tag}, error=${error} where id=${row.id} and status='processing' and tap_refund_id is null`;
    return { ok: status === "done", outcome: status, tap_status: tag };
  };
  if (others.length) {
    const same = others.filter((x: any) => Number(x.amount) === Number(row.amount) && /^re_[A-Za-z0-9_-]+$/.test(x.id || ""));
    if (others.length > 1 || !same.length) return { ...waiting, error: "على الدفعة مرتجع في Tap ما يطابق طلبنا. راجع لوحة Tap ولا تعيد الإرسال." };
    const o = refundOutcome(row, { ok: true, status: 200, data: { currency: row.currency, ...same[0], charge_id: row.charge_id } }, same[0].id);
    return await save(o.status, same[0].id, o.tapStatus, o.status === "done" ? null : row.error);
  }
  let http = 0; try { http = Number(JSON.parse(row.error || "{}").http); } catch { http = Number(/^\{"http":(\d+)/.exec(row.error || "")?.[1] || 0); }
  if (http === 401 || http === 403) return await save("failed", null, "REFUSED", row.error);
  if (Date.now() - new Date(row.decided_at || Date.now()).getTime() > 86400000) return await save("failed", null, "NOT_FOUND", row.error);
  return { ...waiting, error: "ما في مرتجع على الدفعة في Tap للحين. لا تعيد الإرسال، وتحقّق باجر." };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(jwt);
    if (!u?.user) return j({ error: "سجّل دخول أول" }, 401);
    const me = (await sql`select e.id, e.full_name, (e.app_role = 'admin') as owner,
        ('refunds' = any(coalesce(r.permissions,'{}'))) as can_request
      from employees e left join roles r on r.id = e.role_id where e.user_id = ${u.user.id} and e.active`)[0];
    if (!me || !(me.owner || me.can_request)) return j({ error: "ما عندك صلاحية المرتجعات" }, 403);
    const b = await req.json().catch(() => ({}));
    const act = String(b.action || "list");

    if (act === "list") {
      const rows = await sql`select id, slot, charge_id, charge_amount, currency, charge_at, customer_name, customer_phone, description, amount, reason, status,
        requested_by_name, requested_at, decided_by_name, decided_at, decision_note, tap_refund_id, tap_status, error,
        (requested_by = ${u.user.id}) as mine from private.tap_refunds
        order by requested_at desc limit 200`;
      const keys = await sql`select id, last4, active from sanad.api_keys where id like 'tap-%'`;
      return j({ me: me.full_name, owner: me.owner, rows, keys });
    }

    if (act === "lookup") {
      const q = String(b.q || "").trim();
      if (!q) return j({ error: "اكتب رقم العملية أو رقم التلفون" }, 400);
      if (/^chg_/i.test(q)) { const c = await findCharge(q); const res = c ? [c] : []; return j({ results: res, history: await historyFor(res.map((x) => x.charge_id), null) }); }
      const digits = q.replace(/\D/g, "").slice(-8);
      if (digits.length < 8) return j({ error: "رقم التلفون لازم 8 أرقام" }, 400);
      const DAY = 86400000, WIN = 30 * DAY, PAR = 3, BUDGET = 40000, t0 = Date.now();
      const live: string[] = [];
      for (const s of SLOTS) if (await secret(s)) live.push(s);
      let denied = false;
      const missed = new Set<string>();                            // accounts whose live answer is missing or cut short
      const fetched: any[] = [];
      const scan = async (s: string, from: number, to: number) => {
        const hits: any[] = []; let after: string | undefined = undefined, finished = false;
        for (let page = 0; page < 40 && Date.now() - t0 < BUDGET; page++) {
          const body: any = { period: { date: { from, to } }, limit: 50 };
          if (after) body.starting_after = after;
          const r = await tapList(s, body);
          if (isDenied(r)) { denied = true; missed.add(s); }
          const list = r.data?.charges || [];
          let allOlder = list.length > 0;
          for (const c of list) {
            if (c?.id) fetched.push(copyRow(s, c, new Date(t0)));
            const at = Number(c?.transaction?.created || 0);
            if (!at || at >= from) allOlder = false;
            if (at && (at < from || at > to)) continue;            // outside this window: never shown from it
            const ph = `${c?.customer?.phone?.number || ""}`.replace(/\D/g, "");
            if (ph.endsWith(digits) && PAID.includes(c.status)) hits.push(slim(s, c));
          }
          if (page === 0) console.log("scan", JSON.stringify({ s, from, to, st: r.status, err: r.ok ? null : JSON.stringify(r.data?.errors || r.data || null).slice(0, 200), more: r.data?.has_more ?? null, n: list.length, first: list[0]?.transaction?.created ?? null, last: list[list.length - 1]?.transaction?.created ?? null }));
          if (!r.ok) { finished = isEmpty(r); break; }
          if (allOlder || !r.data?.has_more || !list.length) { finished = true; break; }   // allOlder: newest-first list is already past the window
          after = list[list.length - 1].id;
        }
        if (!finished) missed.add(s);
        return hits;
      };
      const finish = async (out: any[], meta: Record<string, unknown>) => {
        const seen = new Set<string>();
        const uniq = out.filter((x) => (seen.has(x.charge_id) ? false : (seen.add(x.charge_id), true)));
        uniq.sort((a, b2) => String(b2.at || "").localeCompare(String(a.at || "")));
        const res = uniq.slice(0, 30);
        // The date staff see is the oldest one among the accounts that didn't answer, not the newest of all accounts.
        const ends = [...missed].map((s) => syncedAt[s] || 0);
        const until = ends.length && Math.min(...ends) > 0 ? new Date(Math.min(...ends)).toISOString().slice(0, 10) : "—";
        const warn = denied ? DENIED_MSG + until + "." : missed.size ? "البحث المباشر في Tap ما اكتمل. النتائج المؤكدة من نسختنا المحفوظة لين " + until + "." : null;
        return j({ results: res, history: await historyFor(res.map((x) => x.charge_id), digits), ...meta, warn, ms: Date.now() - t0 });
      };
      const cp = (await sql`select min(charged_at) as first_at, max(synced_at) as synced_at from private.tap_charges`)[0] || {};
      const copyStart = cp.first_at ? new Date(cp.first_at).getTime() : null;
      const copyUntil = cp.synced_at ? new Date(cp.synced_at).toISOString() : null;
      // Each account has its own last day in the copy: one may be fresh while Tap still refuses another.
      const syncedAt: Record<string, number> = {};
      for (const x of await sql`select slot, max(synced_at) as at from private.tap_charges group by slot`) syncedAt[x.slot] = new Date(x.at).getTime();

      // "Older" pressed: live scan back from `before` (only reaches past what our copy holds).
      if (Number(b.before) > 0) {
        const MAXWIN = Number(b.max_windows) > 0 ? Math.min(Number(b.max_windows), 24) : 12;
        let to = Number(b.before); const out: any[] = []; let windows = 0; let oldest = to;
        while (windows < MAXWIN && !out.length && !denied && Date.now() - t0 < BUDGET) {
          const n = Math.min(PAR, MAXWIN - windows);
          const jobs: Promise<any[]>[] = [];
          for (let w = 0; w < n; w++) { const wto = to - w * WIN; for (const s of live) jobs.push(scan(s, wto - WIN, wto)); }
          for (const h of await Promise.all(jobs)) out.push(...h);
          to = to - n * WIN; oldest = to; windows += n;
        }
        return finish(out, { searched_from: new Date(oldest).toISOString(), next_before: denied ? null : oldest, windows });
      }

      // 1) our copy: whole history, instant.
      const rows = await sql`select ${copyCols} from private.tap_charges c
        where right(regexp_replace(coalesce(c.customer_phone,''),'[^0-9]','','g'),8) = ${digits} and c.status = any(${PAID})
        order by c.charged_at desc limit 50`;
      const out: any[] = rows.map(fromCopy);
      // 2) live Tap only for the days after our copy (from a day before the last sync to now).
      const now = Date.now() + 4 * 3600000;                        // Tap's own stamps run 3 hours ahead
      let windows = 0, oldestFrom = now;
      const whole = await Promise.all(live.map(async (s) => {
        const from = syncedAt[s] ? syncedAt[s] - DAY : now - WIN;
        oldestFrom = Math.min(oldestFrom, from);
        const jobs: Promise<any[]>[] = []; let reached = now;
        for (let wto = now; wto > from && jobs.length < 3; wto -= WIN) { reached = Math.max(from, wto - WIN); jobs.push(scan(s, reached, wto)); }
        windows += jobs.length;
        for (const h of await Promise.all(jobs)) out.push(...h);
        if (reached > from) missed.add(s);                         // more than three windows behind: days in between not looked at
        return missed.has(s) ? null : s;
      }));
      // An account that answered for every day since its copy is kept, so the next search is a page or two.
      const done = whole.filter((s): s is string => !!s);
      if (done.length) {
        const keep = new Map(fetched.filter((r) => done.includes(r.slot)).map((r) => [r.charge_id, r]));
        try {
          if (keep.size) await saveCopy([...keep.values()]);
          // An account with nothing new still answered: move its date too, on its newest row.
          await sql`update private.tap_charges set synced_at = ${new Date(t0)} where charge_id in
            (select distinct on (slot) charge_id from private.tap_charges where slot = any(${done}) order by slot, charged_at desc)`;
        }
        catch (e) { console.log("copy not saved", String((e as Error)?.message || e).slice(0, 200)); }
      }
      const live_ids = new Set(out.filter((x) => !x.from_copy).map((x) => x.charge_id));
      const merged = [...out.filter((x) => !x.from_copy), ...out.filter((x) => x.from_copy && !live_ids.has(x.charge_id))];
      const searched_from = copyStart ? new Date(copyStart).toISOString() : new Date(oldestFrom).toISOString();
      return finish(merged, { searched_from, next_before: copyStart, windows, copy_until: copyUntil });
    }

    if (act === "request") {
      const amt = Number(b.amount), reason = String(b.reason || "").trim();
      if (!(amt > 0)) return j({ error: "المبلغ غلط" }, 400);
      if (reason.length < 3) return j({ error: "اكتب سبب المرتجع" }, 400);
      const c = await findCharge(String(b.charge_id || ""));
      if (!c) return j({ error: "ما لقيت العملية في Tap" }, 404);
      if (c.status !== "CAPTURED") return j({ error: "العملية مو مدفوعة (الحالة " + c.status + ")" }, 400);
      const left = Number(c.amount) - Number(c.refunded || 0);
      if (amt > left + 1e-9) return j({ error: Number(c.refunded || 0) > 0 ? "انرجع من هذي الدفعة قبل " + Number(c.refunded).toFixed(3) + " د.ك، والباقي " + Math.max(0, left).toFixed(3) + " د.ك بس" : "المبلغ أكبر من المدفوع" }, 400);
      const direct = !me.owner && await refundDirect();
      const r = await sql`insert into private.tap_refunds (status, decided_by, decided_by_name, decided_at, slot, charge_id, charge_amount, currency, charge_at, customer_name, customer_phone, description, amount, reason, requested_by, requested_by_name)
        values (${direct ? "processing" : "pending"}, ${direct ? u.user.id : null}, ${direct ? me.full_name : null}, ${direct ? new Date() : null}, ${c.slot}, ${c.charge_id}, ${c.amount}, ${c.currency || "KWD"}, ${c.at}, ${c.name}, ${c.phone}, ${c.description}, ${amt}, ${reason}, ${u.user.id}, ${me.full_name})
        on conflict do nothing returning *`;
      if (!r.length) return j({ error: "في طلب مرتجع مفتوح لنفس العملية" }, 409);
      if (direct) return j({ id: r[0].id, direct: true, ...(await sendRefund(r[0], me.full_name, u.user.id)) });
      await notifyOwners("طلب مرتجع يحتاج موافقة", `${me.full_name} طلب يرجّع ${amt.toFixed(3)} د.ك لـ ${c.name || c.phone || c.charge_id}. السبب: ${reason}`);
      return j({ ok: true, id: r[0].id });
    }

    if (act === "reject" || act === "approve") {
      if (!me.owner) return j({ error: "الموافقة للملاك بس" }, 403);
      const id = String(b.id || "");
      const row = (await sql`select * from private.tap_refunds where id = ${id}`)[0];
      if (!row) return j({ error: "الطلب مو موجود" }, 404);
      if (row.status !== "pending") return j({ error: "الطلب مو بانتظار موافقة" }, 409);
      // Owners may approve any request, including their own (Badr, 7 Dec).
      if (act === "reject") {
        await sql`update private.tap_refunds set status='rejected', decided_by=${u.user.id}, decided_by_name=${me.full_name}, decided_at=now(), decision_note=${String(b.note || "") || null} where id=${id} and status='pending'`;
        return j({ ok: true });
      }
      const claimed = await sql`update private.tap_refunds set status='processing', decided_by=${u.user.id}, decided_by_name=${me.full_name}, decided_at=now()
        where id=${id} and status='pending' returning id`;
      if (!claimed.length) return j({ error: "الطلب انعالج من قبل" }, 409);
      return j(await sendRefund(row, me.full_name, u.user.id));
    }

    // Read-only: asks Tap what happened to a row that is still 'processing'; never creates or retries a refund.
    if (act === "check_refund") {
      if (!me.owner) return j({ error: "التحقق للملاك فقط" }, 403);
      const id = String(b.id || "");
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return j({ error: "رقم الطلب غير صالح" }, 400);
      const row = (await sql`select id, slot, charge_id, amount, currency, status, tap_refund_id, error, decided_at from private.tap_refunds where id=${id}`)[0];
      if (!row || row.status !== "processing") return j({ error: "المرتجع مو بانتظار تأكيد. حدّث الصفحة." }, 409);
      if (!/^re_[A-Za-z0-9_-]+$/.test(row.tap_refund_id || "")) return j(await settleFromCharge(row));
      const r = await tap(row.slot, "/refunds/" + encodeURIComponent(row.tap_refund_id)).catch(() => ({ ok:false, status:0, data:null }));
      const result = refundOutcome(row, r, row.tap_refund_id);
      if (result.status !== "processing") {
        const changed = await sql`update private.tap_refunds set status=${result.status}, tap_status=${result.tapStatus}, error=null
          where id=${id} and status='processing' and tap_refund_id=${row.tap_refund_id} returning id`;
        if (!changed.length) return j({ error: "الحالة اتحدّثت؛ راجع السجل." }, 409);
      }
      return j({ ok: result.status === "done", outcome: result.status, tap_status: result.tapStatus });
    }
    return j({ error: "unknown action" }, 400);
  } catch (e) {
    return j({ error: "خطأ في السيرفر", detail: String((e as Error).message || e).slice(0, 200) }, 500);
  }
});

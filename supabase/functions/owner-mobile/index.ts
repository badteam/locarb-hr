// owner-mobile: the compact owner portal (/my/m/). One person only: the employee in private.app_secrets 'approval_notify_employee' (Badr).
// Actions: list (what waits for his yes) | decide (approve or refuse one) | moves (what staff did, read only)
// The requests live in the kitchen database (money_requests). It is reached with a token HR holds and the kitchen keeps only as a hash;
// the kitchen re-checks the amounts itself before it applies anything (money_request_decide).
import postgres from "npm:postgres@3.4.4";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 3, prepare: false });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "https://locarbkw.com",
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
class Say extends Error {}
class NotLinked extends Say {}   // the kitchen has not installed its two functions yet: the page shows a link to its approvals page

async function kitchen(fn: string, args: Record<string, unknown>) {
  const s = Object.fromEntries((await sql`select key, value from private.app_secrets where key in ('owner_mobile_token','kitchen_url','kitchen_key')`).map((r) => [r.key, r.value]));
  if (!s.owner_mobile_token || !s.kitchen_url || !s.kitchen_key) throw new NotLinked("الموافقات للحين في لوحة المطبخ");
  const r = await fetch(`${s.kitchen_url}/rest/v1/rpc/${fn}`, {
    method: "POST", headers: { "Content-Type": "application/json", apikey: s.kitchen_key },
    body: JSON.stringify({ p_token: s.owner_mobile_token, ...args }), signal: AbortSignal.timeout(15000),
  }).catch(() => { throw new Say("لوحة المطبخ ما ردت، حدّث الصفحة وشوف الطلب قبل ما تعيد"); });
  const d = await r.json().catch(() => null);
  if (r.status === 404 && d?.code === "PGRST202") throw new NotLinked("الموافقات للحين في لوحة المطبخ");
  // P0001 is a sentence the kitchen wrote for a person ("the subscription changed after the request…"); anything else stays in the log
  if (!r.ok) { console.error(fn, r.status, d?.code); throw new Say(d?.code === "P0001" && d.message ? d.message : "لوحة المطبخ ما قبلت الطلب"); }
  return d;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { data: u } = await admin.auth.getUser((req.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""));
    if (!u?.user) return j({ error: "سجّل دخول أول" }, 401);
    const me = (await sql`select e.id from employees e join private.app_secrets s on s.key = 'approval_notify_employee' and s.value = e.id::text
      where e.user_id = ${u.user.id} and e.active and e.app_role = 'admin'`)[0];
    if (!me) return j({ error: "هالصفحة لبدر بس" }, 403);
    const b = await req.json().catch(() => ({}));

    if (b.action === "list") {
      try { return j({ linked: true, rows: (await kitchen("owner_requests_srv", {})) || [] }); }
      catch (e) { if (e instanceof NotLinked) return j({ linked: false, rows: [] }); throw e; }
    }
    if (b.action === "moves") {
      // free subscriptions already reach HR as the kitchen's phone notice (its 113): who is in the title, value and number in the text
      return j({ rows: await sql`select * from (
          select id::text, kind, who, customer, null::text as sub, amount::float8, days, note, place as where, at from private.owner_activity
          union all
          select 'n' || id::text, 'free', replace(title, 'اشتراك مجاني من ', ''), null, substring(body from 'LC-[0-9]+'), substring(body from 'قيمته ([0-9.]*[0-9])')::float8, null, null, 'الاشتراكات', created_at
            from notifications where employee_id = ${me.id} and params->>'source' = 'approval' and params->>'ref' like 'free-%'
        ) x order by at desc limit 200` });
    }
    if (b.action === "decide") {
      const id = Number(b.id);
      if (!Number.isSafeInteger(id) || typeof b.ok !== "boolean") return j({ error: "طلب غير صالح" }, 400);
      await kitchen("owner_decide_srv", { p_id: id, p_ok: b.ok });
      const cut = (x: unknown) => String(x ?? "").slice(0, 120) || null;
      try {
        await sql`select private.owner_activity_add(${"req:" + id}, ${b.ok ? "approved" : "rejected"}, 'أنت', ${cut(b.customer)}, null, null, ${cut(b.label)}, null, false)`;
      } catch (e) { console.error("log", (e as Error).message); }   // the decision itself is already saved
      return j({ ok: true });
    }
    return j({ error: "unknown action" }, 400);
  } catch (e) {
    if (e instanceof Say) return j({ error: e.message }, 409);
    console.error(e);
    return j({ error: "خطأ في السيرفر" }, 500);
  }
});

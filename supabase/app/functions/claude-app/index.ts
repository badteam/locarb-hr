// claude-app — APP project (ismnxzvywbhboxgiiuqh). Deploy with verify_jwt = false
// (the caller's token is an HR portal token, checked below against HR).
// Called only by the HR locarb-mcp function: POST {tool: "voice"|"subs", days}
// with the employee's own HR token. Returns totals only — no customer data.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (set by Supabase). No secrets in this file.

const HR_URL = Deno.env.get("LOCARB_HR_URL") ?? "https://kuvccaqlyyskuvwoykbs.supabase.co";
// HR publishable key: public by design (already used by the portal pages).
const HR_KEY = Deno.env.get("LOCARB_HR_KEY") ?? "sb_publishable_u9vFCqjbA8EdduLuj_Smzw_ZjXRCly_";
const APP_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const NEED: Record<string, string[]> = {
  voice: ["claude_media", "claude_subs"],
  subs: ["claude_subs"],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function appRpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${APP_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${fn} failed (${r.status})`);
  return await r.json();
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const tok = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!tok) return json(401, { error: "sign in first" });

  // who is this? ask HR with the employee's own token
  const meRes = await fetch(`${HR_URL}/rest/v1/rpc/mcp_me`, { headers: { apikey: HR_KEY, Authorization: `Bearer ${tok}` } });
  if (meRes.status === 401) return json(401, { error: "sign in again" });
  const me = meRes.ok ? await meRes.json().catch(() => null) : null;
  if (!me || !me.employee_id) return json(403, { error: "not an active LoCarb employee" });
  const scopes: string[] = me.scopes ?? [];

  const body = await req.json().catch(() => ({}));
  const tool = String(body?.tool ?? "");
  if (!NEED[tool]) return json(400, { error: "unknown tool" });
  if (!NEED[tool].some((s) => scopes.includes(s))) return json(403, { error: `no_access: this needs one of ${NEED[tool].join(", ")}` });
  const days = Math.min(90, Math.max(1, Math.trunc(Number(body?.days ?? 30)) || 30));

  try {
    if (tool === "voice") return json(200, await appRpc("bot_voc_summary", { p_days: days }));
    return json(200, await appRpc("claude_subs_stats", { p_days: days, p_fin: scopes.includes("claude_finance") }));
  } catch (e) {
    return json(502, { error: String((e as Error).message ?? e) });
  }
});

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { clean } from "./clean.ts";

// Deletes punch photos older than private.selfie_keep_days() (45). Files must go through the Storage API: deleting
// their rows in SQL is blocked and would leave the files behind. Called once a day by pg_cron.
Deno.serve(async (req) => {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: secret } = await admin.rpc("get_app_secret", { p_key: "selfie_cleanup_secret" });
  if (!secret || req.headers.get("x-cron-token") !== secret) return new Response("forbidden", { status: 403 });
  const r = await clean(admin);
  return new Response(JSON.stringify(r), { status: r.error ? 500 : 200, headers: { "content-type": "application/json" } });
});

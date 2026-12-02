import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// DISABLED 2026-12-02 (security, Badr approved). Self-activation let anyone who knew an active
// employee's phone number create that employee's login. HR now creates logins from the employee
// page (employee-account function, needs manage_employees). Old code: ROLLBACK_old_index.ts.txt
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  return new Response(JSON.stringify({ ok: false, error: "disabled" }), {
    status: 410,
    headers: { ...cors, "Content-Type": "application/json" },
  });
});

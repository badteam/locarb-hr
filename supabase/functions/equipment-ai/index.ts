import { createClient } from "npm:@supabase/supabase-js@2";

// Reads the rating / serial plate of a kitchen unit from a photo (bucket "equipment") and returns brand, model, serial.
// Only for people who manage the equipment register. Writes nothing; the screen fills the form and the person saves.
// Uses the same AI key the owner saved on the settings page (anthropic_api_key).
const MODEL = Deno.env.get("DOCUMENT_MODEL") ?? "claude-sonnet-5-5";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const b64 = (buf: ArrayBuffer) => { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s) };

const TOOL = { name: "save_plate", description: "Save what the plate says.", input_schema: { type: "object", properties: {
  brand: { type: "string", description: "Manufacturer / brand" }, model: { type: "string", description: "Model number" },
  serial_no: { type: "string", description: "Serial number (S/N), exactly as printed" },
  kind: { type: "string", enum: ["fridge", "freezer", "chiller", "grill", "charcoal", "oven", "micro", "other", ""], description: "What kind of unit this plate belongs to, if clear" },
  year: { type: "string", description: "Manufacture year if printed" },
  uncertain_fields: { type: "array", items: { type: "string" } } }, required: ["brand", "model", "serial_no"] } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: acc } = await user.rpc("my_access");
  if (!acc || !(acc.is_owner || (acc.permissions || []).includes("manage_equipment"))) return json({ ok: false, error: "not allowed" }, 403);
  const { action, path } = await req.json().catch(() => ({}));
  if (action !== "plate" || typeof path !== "string") return json({ ok: false, error: "bad request" }, 400);
  const { data: file, error } = await user.storage.from("equipment").download(path);   // the person's own access decides
  if (error || !file) return json({ ok: false, error: "could not open file" }, 403);
  const { data: key } = await admin.rpc("get_app_secret", { p_key: "anthropic_api_key" });
  if (!key) return json({ ok: false, error: "not_configured" });
  const type = file.type && file.type.startsWith("image/") ? file.type : "image/jpeg";
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key as string, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 800, tools: [TOOL], tool_choice: { type: "auto" }, messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: type, data: b64(await file.arrayBuffer()) } },
      { type: "text", text: "This is a photo of the rating / serial plate (or sticker) of a commercial kitchen unit in a restaurant in Kuwait. Read the brand, model and serial number exactly as printed. Leave a field empty if it is not on the plate. Do not guess. Answer only by calling save_plate once." },
    ] }] }),
  });
  if (!res.ok) return json({ ok: false, error: res.status === 401 ? "invalid_key" : "reader error " + res.status });
  const out = await res.json();
  const d = out.content?.find((c: any) => c.type === "tool_use")?.input;
  return d ? json({ ok: true, data: d }) : json({ ok: false, error: "unreadable" });
});

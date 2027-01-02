// Portal single sign-on: a signed-in portal user asks to open one of the
// Supabase-based apps (HR / inventory / GPS / devices / سند). We check the portal grants that app,
// then mint a NEW separate session for the same user so the app and the
// portal never share (and rotate) the same refresh token.
// 2 Jan 2027 (Badr: «افحص الدخول»): the other way too. A staff member signed in to HR asks to open the
// portal (app 'portal'); many are signed in to HR for months and no longer know their password.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const PORTAL_ORIGINS = ['https://locarbkw.com', 'https://www.locarbkw.com'];
const HR_ORIGINS = ['https://hr.locarbkw.com', 'https://badteam.github.io'];
const ALLOWED_ORIGINS = [...PORTAL_ORIGINS, ...HR_ORIGINS];
// all of these open the same HR app (badteam.github.io/locarb-hr) on different pages
const SSO_APPS = ['hr', 'stock', 'fleet', 'devices', 'monitor'];

function cors(origin: string | null) {
  const o = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': o,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const h = cors(origin);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json' } });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
    const authHeader = req.headers.get('Authorization') ?? '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '');
    if (!jwt) return json({ error: 'no_session' }, 401);

    const { app } = await req.json().catch(() => ({}));
    const toPortal = app === 'portal';
    if (!toPortal && !SSO_APPS.includes(app)) return json({ error: 'app_not_supported' }, 400);
    if (toPortal && !(origin && HR_ORIGINS.includes(origin))) return json({ error: 'app_not_supported' }, 400);

    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: u, error: ue } = await admin.auth.getUser(jwt);
    if (ue || !u?.user?.email) return json({ error: 'no_session' }, 401);

    // Ask the database, as this user, what the portal grants them.
    const asUser = createClient(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });
    const { data: me, error: me_err } = await asUser.rpc('my_portal');
    if (me_err || !me?.allowed || me?.must_change_password) return json({ error: 'not_allowed' }, 403);
    if (!toPortal) {
      const apps: { key: string }[] = me.apps ?? [];
      if (!apps.some((a) => a.key === app)) return json({ error: 'not_allowed' }, 403);
    }

    // Mint a fresh session for this same user (no email is sent).
    const { data: link, error: le } = await admin.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
    if (le || !link?.properties?.hashed_token) return json({ error: 'link_failed' }, 500);
    const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: v, error: ve } = await pub.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
    if (ve || !v?.session) return json({ error: 'verify_failed' }, 500);
    const s = v.session;
    return json({
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_in: s.expires_in,
      expires_at: s.expires_at,
      token_type: s.token_type ?? 'bearer',
    });
  } catch (_e) {
    return json({ error: 'server_error' }, 500);
  }
});

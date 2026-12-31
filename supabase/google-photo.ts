// Supabase Edge Function "google-photo".
// Fetches one photo that a staff member picked in Google Photos, for site updates (see google-photos.js).
// Google doesn't let a web page download picked photos by itself, so this passes them on. It keeps nothing.
// Only a logged-in staff member can use it, and only for Google's own photo addresses.
//
// Google side, once (console.cloud.google.com, in the project "UAS Website"):
//   1. APIs & Services -> Library: enable the "Google Photos Picker API".
//   2. Google Auth Platform -> Branding / Audience: app name "Urban Arch Studio", audience External, and add the
//      Google accounts that will choose photos as Test users.
//   3. Google Auth Platform -> Data access: add the scope .../auth/photospicker.mediaitems.readonly
//   4. Google Auth Platform -> Clients -> Create client -> Web application. Authorized JavaScript origins:
//      https://urbanarchstudio.in   Copy the Client ID into CLIENT_ID in google-photos.js. No client secret is used.
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor, name it google-photo,
// paste this file, Deploy. Then in the function's Details, turn OFF "Verify JWT with legacy secret"
// (this code checks the login itself). It needs no secrets.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const MAX = 15 * 1024 * 1024;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// the project's secret key: new-style keys first, then the legacy service_role key
function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
    const k = keys.default || Object.values(keys)[0];
    if (k) return String(k);
  } catch (_) { /* fall through */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'POST only.' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // only a logged-in studio staff member may use this
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: who } = await admin.auth.getUser(token);
  if (!who?.user) return reply(401, { error: 'Please log in again.' });
  const { data: staff } = await admin.from('staff').select('user_id').eq('user_id', who.user.id).maybeSingle();
  if (!staff) return reply(403, { error: 'Only studio staff can do this.' });

  let url: URL, pass = '';
  try {
    const body = await req.json();
    url = new URL(String(body.url));
    pass = String(body.pass || '');
  } catch (_) { return reply(400, { error: 'The photo’s address is missing.' }); }
  if (url.protocol !== 'https:' || url.port || !/^[a-z0-9-]+\.googleusercontent\.com$/.test(url.hostname) || !/^[\w.~+\/=-]+$/.test(pass)) {
    return reply(400, { error: 'That is not a Google Photos picture.' });
  }

  try {
    // Google makes the smaller size, and turns iPhone photos (HEIC) into ones every browser can show
    const r = await fetch(`${url.href}=w1600-h1600`, { headers: { Authorization: `Bearer ${pass}` } });
    if (!r.ok) {
      console.error('Google Photos:', r.status);
      await r.body?.cancel();
      return reply(502, { error: r.status === 401 || r.status === 403 ? 'Google no longer allows this photo to be read. Choose it again.' : 'Google Photos did not send the photo. Please try again.' });
    }
    if (!/^image\//.test(r.headers.get('Content-Type') || '')) { await r.body?.cancel(); return reply(502, { error: 'Google Photos did not send a photo.' }); }
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength > MAX) return reply(502, { error: 'The photo is too big.' });
    return new Response(bytes, { headers: { ...cors, 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error(e);
    return reply(502, { error: 'The photo could not be fetched. Please try again.' });
  }
});

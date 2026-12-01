// Supabase Edge Function "manage-client".
// Lets studio staff create client logins, change a client's password or username, and remove a login.
// It runs on Supabase's servers, where the secret key lives; the website never sees that key.
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor, name it manage-client,
// paste this file, Deploy. Then in the function's Details, turn OFF "Verify JWT with legacy secret"
// (this code checks the login itself).
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const DOMAIN = 'portal.urbanarchstudio.in';
const USERNAME = /^[a-z0-9][a-z0-9._-]{1,39}$/;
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

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch (_) { return reply(400, { error: 'Bad request.' }); }
  const username = String(body.username || '').trim().toLowerCase();
  const password = body.password ? String(body.password) : '';
  if (!USERNAME.test(username)) {
    return reply(400, { error: 'A username needs 2 to 40 small letters or numbers (dots, dashes and underscores are fine).' });
  }
  if (password && password.length < 6) return reply(400, { error: 'A password needs at least 6 characters.' });

  const { data: row } = await admin.from('clients').select('username, user_id').eq('username', username).maybeSingle();

  switch (body.action) {
    case 'create': {
      if (row) return reply(409, { error: `“${username}” is already a client login.` });
      if (!password) return reply(400, { error: 'The new login needs a password.' });
      const { data, error } = await admin.auth.admin.createUser({
        email: `${username}@${DOMAIN}`, password, email_confirm: true,
        user_metadata: { username, role: 'client' },
      });
      if (error || !data.user) {
        return reply(400, { error: /already|exists|registered/i.test(error?.message || '') ? `“${username}” is already taken.` : (error?.message || 'Could not create the login.') });
      }
      const { error: e2 } = await admin.from('clients').insert({ username, user_id: data.user.id, name: String(body.name || '').slice(0, 120) });
      if (e2) { await admin.auth.admin.deleteUser(data.user.id); return reply(400, { error: e2.message }); }
      return reply(200, { ok: true });
    }
    case 'password': {
      if (!row?.user_id) return reply(404, { error: `There is no login “${username}”.` });
      if (!password) return reply(400, { error: 'Type the new password.' });
      const { error } = await admin.auth.admin.updateUserById(row.user_id, { password });
      return error ? reply(400, { error: error.message }) : reply(200, { ok: true });
    }
    case 'rename': {
      const to = String(body.to || '').trim().toLowerCase();
      if (!row?.user_id) return reply(404, { error: `There is no login “${username}”.` });
      if (!USERNAME.test(to)) return reply(400, { error: 'A username needs 2 to 40 small letters or numbers (dots, dashes and underscores are fine).' });
      if (to === username) return reply(200, { ok: true });
      const { data: taken } = await admin.from('clients').select('username').eq('username', to).maybeSingle();
      if (taken) return reply(409, { error: `“${to}” is already a client login.` });
      const { error } = await admin.auth.admin.updateUserById(row.user_id, {
        email: `${to}@${DOMAIN}`, email_confirm: true, user_metadata: { username: to, role: 'client' },
      });
      if (error) return reply(400, { error: /already|exists|registered/i.test(error.message) ? `“${to}” is already taken.` : error.message });
      const { error: e2 } = await admin.from('clients').update({ username: to }).eq('username', username); // projects follow (on update cascade)
      if (e2) {
        await admin.auth.admin.updateUserById(row.user_id, { email: `${username}@${DOMAIN}`, email_confirm: true });
        return reply(400, { error: e2.message });
      }
      return reply(200, { ok: true });
    }
    case 'delete': {
      if (!row) return reply(200, { ok: true });
      const { count } = await admin.from('projects').select('id', { count: 'exact', head: true }).eq('client_username', username);
      if (count) return reply(409, { error: 'This login still has projects on it.' });
      if (row.user_id) await admin.auth.admin.deleteUser(row.user_id);
      await admin.from('clients').delete().eq('username', username);
      return reply(200, { ok: true });
    }
    default:
      return reply(400, { error: 'Unknown action.' });
  }
});

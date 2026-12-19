// Supabase Edge Function "notify-client".
// Emails a client that their project has an update, when studio staff press "Notify client" on the staff page.
// Only a logged-in staff member can use it, and it only writes to the client email saved with that project.
//
// Emails go out through Resend, like the enquiry alerts (free plan: 100 emails a day, shared with them).
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor, name it notify-client,
// paste this file, Deploy. Then in the function's Details, turn OFF "Verify JWT with legacy secret"
// (this code checks the login itself).
// Secrets: none to add. It uses the ones set for enquiry-alert:
//   RESEND_API_KEY  the API key from resend.com
//   ALERT_FROM      its address is the sender; it must be on the domain verified in Resend
//   ALERT_TO        where the client's replies go (optional; utkarsh@urbanarchstudio.in if not set)
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const PORTAL = 'https://urbanarchstudio.in/portal.html';
const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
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
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply(405, { error: 'POST only.' });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false, autoRefreshToken: false } });

  // only a logged-in studio staff member may use this
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: who } = await db.auth.getUser(token);
  if (!who?.user) return reply(401, { error: 'Please log in again.' });
  const { data: staff } = await db.from('staff').select('user_id').eq('user_id', who.user.id).maybeSingle();
  if (!staff) return reply(403, { error: 'Only studio staff can do this.' });

  const apiKey = Deno.env.get('RESEND_API_KEY');
  const sender = (Deno.env.get('ALERT_FROM') || '').match(/[^\s<>]+@[^\s<>]+/)?.[0];
  if (!apiKey || !sender) return reply(500, { error: 'Email is not set up: the secrets RESEND_API_KEY and ALERT_FROM are needed in Supabase.' });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch (_) { return reply(400, { error: 'Bad request.' }); }
  const message = String(body.message || '').trim().slice(0, 4000);
  if (!message) return reply(400, { error: 'The message is empty.' });

  const { data: row, error } = await db.from('projects').select('data').eq('id', String(body.project || '')).maybeSingle();
  if (error) return reply(500, { error: error.message });
  if (!row) return reply(404, { error: 'This project is no longer there.' });
  const project = (row.data && row.data.project) || {};
  const to = String(project.email || '').split(/[,;]/).map((s: string) => s.trim()).filter(Boolean);
  if (!to.length) return reply(400, { error: 'This project has no client email yet.' });
  const wrong = to.find((a: string) => !EMAIL.test(a));
  if (wrong || to.length > 5) return reply(400, { error: wrong ? `“${wrong}” is not a full email address.` : 'An update can go to 5 addresses at most.' });

  const title = String(project.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:600px">
<div style="white-space:pre-wrap">${esc(message).split(PORTAL).join(`<a href="${PORTAL}" style="color:#1a1a1a">${PORTAL}</a>`).replace(/\r?\n/g, '<br>')}</div></div>`;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `Urban Arch Studio <${sender}>`, to, reply_to: Deno.env.get('ALERT_TO') || 'utkarsh@urbanarchstudio.in',
      subject: title ? `Update on your project: ${title}` : 'Update on your project', html, text: message,
    }),
  });
  if (!r.ok) {
    console.error('Not sent:', r.status, await r.text());
    return reply(502, { error: r.status === 429 ? 'The email limit for today is reached. Try again tomorrow, or use WhatsApp.' : 'The email service did not accept the message. Check the client\'s email address and try again.' });
  }
  return reply(200, { ok: true });
});

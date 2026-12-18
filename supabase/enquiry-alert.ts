// Supabase Edge Function "enquiry-alert".
// Emails the studio when a website enquiry arrives (the Contact page forms; see enquiries.sql) and when a
// client logs in to the client portal (downloads-and-login-alert.sql).
// The database calls this function after every new enquiry or client visit. The function doesn't trust
// what the call says: it reads what hasn't been emailed yet with its own key, emails each one, and marks
// it as emailed. So calling it from anywhere else can't send anything new.
//
// Emails go out through Resend (resend.com, free plan: 100 emails a day).
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor, name it enquiry-alert,
// paste this file, Deploy. Then in the function's Details, turn OFF "Verify JWT with legacy secret".
// Secrets (Edge Functions -> Secrets):
//   RESEND_API_KEY  the API key from resend.com (starts with re_)
//   ALERT_TO        where the alerts go, e.g. utkarsh@urbanarchstudio.in (optional; this is the default)
//   ALERT_FROM      optional; leave it out to send from Resend's test address, which can only send to the
//                   email address the Resend account was made with
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const STAFF_PAGE = 'https://urbanarchstudio.in/admin.html';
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
const when = (t: string) => new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

type Enquiry = {
  id: string; kind: 'project' | 'job'; name: string; email: string; phone: string | null;
  message: string | null; details: Record<string, unknown>; page: string | null; created_at: string;
};

function compose(e: Enquiry) {
  const d = e.details || {};
  const job = e.kind === 'job';
  const rows: [string, string][] = [
    ['Name', e.name], ['Email', e.email], ['Phone', e.phone || ''],
    ...(job
      ? [['Job type', String(d.jobType || '')], ['Role', String(d.role || '')], ['Experience', String(d.experience || '')], ['CV / portfolio', String(d.portfolio || '')]] as [string, string][]
      : [['Interested in', Array.isArray(d.interest) ? d.interest.join(', ') : ''], ['Project location', String(d.location || '')]] as [string, string][]),
    ['Sent', when(e.created_at)],
  ].filter(([, v]) => v) as [string, string][];
  const subject = job ? `New job application: ${e.name}${d.role ? ` (${d.role})` : ''}` : `New project enquiry: ${e.name}`;
  const digits = String(e.phone || '').replace(/\D/g, '');
  const wa = digits.length === 10 ? '91' + digits : digits.length >= 11 ? digits : '';
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:600px">
<p style="margin:0 0 16px">${job ? 'A new job application' : 'A new project enquiry'} came in through the website.</p>
<table style="border-collapse:collapse;margin:0 0 16px">${rows.map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:#666;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`).join('')}</table>
${e.message ? `<p style="margin:0 0 16px;padding:12px 16px;background:#f3f1ef;border-radius:8px;white-space:pre-wrap">${esc(e.message)}</p>` : ''}
<p style="margin:0 0 8px">Reply to this email to write back to ${esc(e.name)}${wa ? `, or <a href="https://wa.me/${wa}">message them on WhatsApp</a>` : ''}.</p>
<p style="margin:0;color:#666">All enquiries: <a href="${STAFF_PAGE}">staff page → Enquiries</a></p></div>`;
  const text = [`${job ? 'A new job application' : 'A new project enquiry'} came in through the website.`, '',
    ...rows.map(([k, v]) => `${k}: ${v}`), '', e.message || '', '', `All enquiries: ${STAFF_PAGE}`].join('\n');
  return { subject, html, text };
}

type Visit = { id: number; client_username: string; visited_at: string };

function composeVisit(v: Visit, client: string, projects: string[]) {
  const who = client || v.client_username;
  const rows: [string, string][] = [['Client', who], ['Username', v.client_username],
    [projects.length === 1 ? 'Project' : 'Projects', projects.join(', ')], ['Time', when(v.visited_at)]]
    .filter(([, x]) => x) as [string, string][];
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:600px">
<p style="margin:0 0 16px">${esc(who)} logged in to the client portal.</p>
<table style="border-collapse:collapse;margin:0 0 16px">${rows.map(([k, x]) => `<tr><td style="padding:4px 16px 4px 0;color:#666;vertical-align:top">${esc(k)}</td><td style="padding:4px 0">${esc(x)}</td></tr>`).join('')}</table>
<p style="margin:0;color:#666">You get at most one of these per client per hour. <a href="${STAFF_PAGE}">Open the staff page</a></p></div>`;
  const text = [`${who} logged in to the client portal.`, '', ...rows.map(([k, x]) => `${k}: ${x}`), '', `Staff page: ${STAFF_PAGE}`].join('\n');
  return { subject: `Client login: ${who}`, html, text };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) return reply(500, { error: 'RESEND_API_KEY is not set' });
  const to = Deno.env.get('ALERT_TO') || 'utkarsh@urbanarchstudio.in';
  const from = Deno.env.get('ALERT_FROM') || 'Urban Arch Studio website <onboarding@resend.dev>';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false } });

  // enquiries from the last 2 days not yet emailed (older ones are never emailed late)
  const since = new Date(Date.now() - 2 * 86400000).toISOString();
  const { data, error } = await db.from('enquiries')
    .select('id, kind, name, email, phone, message, details, page, created_at')
    .is('alerted_at', null).gte('created_at', since).order('created_at').limit(20);
  if (error) return reply(500, { error: error.message });

  const email = (mail: Record<string, unknown>) => fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], ...mail }),
  });

  let sent = 0;
  const failed: string[] = [];
  for (const e of (data || []) as Enquiry[]) {
    // claim it first, so two calls at once can't email the same enquiry twice
    const claim = await db.from('enquiries').update({ alerted_at: new Date().toISOString() })
      .eq('id', e.id).is('alerted_at', null).select('id');
    if (claim.error || !claim.data || !claim.data.length) continue;
    const { subject, html, text } = compose(e);
    const r = await email({ reply_to: e.email, subject, html, text });
    if (r.ok) { sent++; continue; }
    failed.push(`${e.id}: ${r.status} ${await r.text()}`);
    await db.from('enquiries').update({ alerted_at: null }).eq('id', e.id); // try again with the next enquiry
  }

  // client portal logins; before downloads-and-login-alert.sql is run the table is missing, and this part is skipped
  const visits = await db.from('portal_visits').select('id, client_username, visited_at')
    .is('alerted_at', null).gte('visited_at', since).order('visited_at').limit(20);
  if (visits.error) console.warn('Client logins could not be read:', visits.error.message);
  for (const v of (visits.data || []) as Visit[]) {
    const claim = await db.from('portal_visits').update({ alerted_at: new Date().toISOString() })
      .eq('id', v.id).is('alerted_at', null).select('id');
    if (claim.error || !claim.data || !claim.data.length) continue;
    const [c, p] = await Promise.all([
      db.from('clients').select('name').eq('username', v.client_username).maybeSingle(),
      db.from('projects').select('title:data->project->>title').eq('client_username', v.client_username),
    ]);
    const titles = ((p.data || []) as { title: string | null }[]).map((x) => x.title || '').filter(Boolean);
    const r = await email(composeVisit(v, c.data?.name || '', titles));
    if (r.ok) { sent++; continue; }
    failed.push(`visit ${v.id}: ${r.status} ${await r.text()}`);
    await db.from('portal_visits').update({ alerted_at: null }).eq('id', v.id); // try again with the next call
  }
  if (failed.length) console.error('Some alerts were not sent:', failed.join(' | '));
  return reply(failed.length ? 502 : 200, { sent, failed: failed.length });
});

// Supabase Edge Function "enquiry-alert".
// Emails the studio when a website enquiry arrives (the Contact page forms; see enquiries.sql).
// The database calls this function after every new enquiry (enquiry-alert.sql). The function doesn't trust
// what the call says: it reads the enquiries that haven't been emailed yet with its own key, emails each
// one, and marks it as emailed. So calling it from anywhere else can't send anything new.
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

  let sent = 0;
  const failed: string[] = [];
  for (const e of (data || []) as Enquiry[]) {
    // claim it first, so two calls at once can't email the same enquiry twice
    const claim = await db.from('enquiries').update({ alerted_at: new Date().toISOString() })
      .eq('id', e.id).is('alerted_at', null).select('id');
    if (claim.error || !claim.data || !claim.data.length) continue;
    const { subject, html, text } = compose(e);
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], reply_to: e.email, subject, html, text }),
    });
    if (r.ok) { sent++; continue; }
    failed.push(`${e.id}: ${r.status} ${await r.text()}`);
    await db.from('enquiries').update({ alerted_at: null }).eq('id', e.id); // try again with the next enquiry
  }
  if (failed.length) console.error('Some alerts were not sent:', failed.join(' | '));
  return reply(failed.length ? 502 : 200, { sent, failed: failed.length });
});

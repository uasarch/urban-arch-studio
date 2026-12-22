// Supabase Edge Function "website-reach".
// Reads the website's visitor numbers from Google Analytics (GA4) for the staff page's "Website reach" screen.
// Only a logged-in staff member can use it. It only reads; the Google key stays on Supabase's servers.
//
// Google side, once:
//   1. console.cloud.google.com: make a project, and enable the "Google Analytics Data API" in it.
//   2. IAM & Admin -> Service accounts: create one (no role needed), then Keys -> Add key -> JSON. A file downloads.
//   3. analytics.google.com -> Admin -> Property access management: add the service account's email as a Viewer.
//      If it says "This email doesn't match a Google Account", use the form at
//      developers.google.com/analytics/devguides/config/admin/v1/rest/v1alpha/properties.accessBindings/create instead:
//      parent properties/<Property ID>, body { "user": "<the email>", "roles": ["predefinedRoles/viewer"] }.
//   4. analytics.google.com -> Admin -> Property details: copy the Property ID (numbers only, not the G-... one).
// Deploy: Supabase -> Edge Functions -> Deploy a new function -> Via Editor, name it website-reach,
// paste this file, Deploy. Then in the function's Details, turn OFF "Verify JWT with legacy secret"
// (this code checks the login itself).
// Secrets (Edge Functions -> Secrets):
//   GA_PROPERTY_ID  the Property ID from step 4
//   GA_KEY          everything inside the JSON file from step 2. Never put that file in the website's folder.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const BEGAN = '2026-12-08'; // the day Google Analytics went on the website
const PERIODS = [7, 28, 90];
const EVENTS = ['generate_lead', 'job_application', 'phone_click', 'whatsapp_click', 'email_click'];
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

// a problem the studio can fix, in words for the staff page
class Say extends Error {}

const b64 = (x: string | ArrayBuffer) => {
  const bytes = typeof x === 'string' ? new TextEncoder().encode(x) : new Uint8Array(x);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

// a one-hour, read-only pass from Google, made with the service account's key
let pass = { token: '', until: 0 };
async function googlePass(key: { client_email: string; private_key: string }): Promise<string> {
  if (pass.until > Date.now()) return pass.token;
  const iat = Math.floor(Date.now() / 1000);
  const text = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({
    iss: key.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600,
  }));
  let sig: ArrayBuffer;
  try {
    const der = Uint8Array.from(atob(key.private_key.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')), (c) => c.charCodeAt(0));
    const k = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', k, new TextEncoder().encode(text));
  } catch (_) { throw new Say('The Google key in GA_KEY is damaged. Paste the whole JSON file into the secret again.'); }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${text}.${b64(sig)}` }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    console.error('Google token:', r.status, j.error, j.error_description);
    throw new Say('Google did not accept the key in GA_KEY. It may have been deleted: make a new JSON key and save it in the secret.');
  }
  pass = { token: j.access_token, until: Date.now() + 50 * 60000 };
  return pass.token;
}

type Row = { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] };
const dim = (r: Row, i: number) => r.dimensionValues?.[i]?.value || '';
const num = (r: Row | undefined, i: number) => Number(r?.metricValues?.[i]?.value) || 0;

const day = (iso: string, plus: number) => new Date(Date.parse(iso + 'T00:00:00Z') + plus * 86400000).toISOString().slice(0, 10);

async function reach(days: number, property: string, key: { client_email: string; private_key: string }) {
  const today = new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10); // in India
  const first = day(today, 1 - days), from = first < BEGAN ? BEGAN : first;
  const now = { startDate: from, endDate: today, name: 'now' };
  const was = { startDate: day(first, -days), endDate: day(first, -1), name: 'before' };
  const compare = was.startDate >= BEGAN; // only against a period that was counted in full
  const names = (...n: string[]) => n.map((name) => ({ name }));
  const top = (metricName: string) => [{ metric: { metricName }, desc: true }];

  const token = await googlePass(key);
  const ask = async (requests: unknown[]) => {
    const r = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:batchRunReports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return (j.reports || []).map((x: { rows?: Row[] }) => x.rows || []) as Row[][];
    const msg = String(j.error?.message || '');
    console.error('Google Analytics:', r.status, msg);
    if (/has not been used|is disabled/i.test(msg)) throw new Say('The "Google Analytics Data API" is not enabled in the Google Cloud project yet. If it was enabled just now, wait five minutes and refresh.');
    if (r.status === 403) throw new Say(`Google Analytics has not given access yet. In Google Analytics, Admin, Property access management, add ${key.client_email} as a Viewer, and check that GA_PROPERTY_ID is right.`);
    if (r.status === 429) throw new Say('Google Analytics is busy. Please try again in an hour.');
    throw new Say('Google Analytics did not answer. Please try again in a few minutes.');
  };
  // Google takes at most five reports in one request
  const [[totals, daily, pages, sources, cities], [actions]] = await Promise.all([
    ask([
      { dateRanges: compare ? [now, was] : [now], metrics: names('activeUsers', 'sessions', 'screenPageViews') },
      { dateRanges: [now], dimensions: names('date'), metrics: names('activeUsers', 'screenPageViews') },
      { dateRanges: [now], dimensions: names('pagePath', 'pageTitle'), metrics: names('screenPageViews'), orderBys: top('screenPageViews'), limit: '500' },
      { dateRanges: [now], dimensions: names('sessionDefaultChannelGroup'), metrics: names('sessions'), orderBys: top('sessions'), limit: '10' },
      { dateRanges: [now], dimensions: names('city', 'country'), metrics: names('activeUsers'), orderBys: top('activeUsers'), limit: '10' },
    ]),
    ask([
      { dateRanges: [now], dimensions: names('eventName'), metrics: names('eventCount'), dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: EVENTS } } } },
    ]),
  ]);

  // with two date ranges, Google adds the range's name as the last dimension
  const sum = (name: string) => {
    const r = compare ? totals.find((x) => dim(x, 0) === name) : totals[0];
    return { visitors: num(r, 0), visits: num(r, 1), views: num(r, 2) };
  };
  const byDay = new Map(daily.map((r) => [dim(r, 0), r]));
  const each = [];
  for (let d = from; d <= today; d = day(d, 1)) {
    const r = byDay.get(d.replace(/-/g, ''));
    each.push({ date: d, visitors: num(r, 0), views: num(r, 1) });
  }
  // one line per page: "/projects/" and "/projects/index.html" are the same one
  const byPage = new Map<string, { path: string; title: string; views: number }>();
  for (const r of pages) {
    const path = dim(r, 0).replace(/index\.html$/, '') || '/';
    const p = byPage.get(path) || { path, title: dim(r, 1), views: 0 };
    p.views += num(r, 0);
    byPage.set(path, p);
  }
  return {
    days, from, to: today, began: BEGAN, now: sum('now'), before: compare ? sum('before') : null, daily: each,
    pages: [...byPage.values()].sort((a, b) => b.views - a.views).slice(0, 10),
    sources: sources.map((r) => ({ name: dim(r, 0), visits: num(r, 0) })),
    cities: cities.map((r) => ({ city: dim(r, 0), country: dim(r, 1), visitors: num(r, 0) })),
    actions: Object.fromEntries(EVENTS.map((e) => [e, num(actions.find((r) => dim(r, 0) === e), 0)])),
  };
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

  let days = 28;
  try { days = Number((await req.json()).days); } catch (_) { /* the usual period */ }
  if (!PERIODS.includes(days)) days = 28;

  try {
    const property = (Deno.env.get('GA_PROPERTY_ID') || '').trim(), raw = Deno.env.get('GA_KEY') || '';
    if (!property || !raw) throw new Say('The secrets GA_PROPERTY_ID and GA_KEY are not both saved in Supabase yet.');
    if (!/^\d+$/.test(property)) throw new Say('GA_PROPERTY_ID should be numbers only. It is the Property ID in Google Analytics, not the G-… one.');
    let key;
    try { key = JSON.parse(raw); } catch (_) { /* said below */ }
    if (!key?.client_email || !key?.private_key) throw new Say('GA_KEY is not complete. Paste everything inside the JSON file, from the first { to the last }.');
    return reply(200, await reach(days, property, key));
  } catch (e) {
    if (e instanceof Say) return reply(502, { error: e.message });
    console.error(e);
    return reply(500, { error: 'The visitor numbers could not be read. Please try again in a few minutes.' });
  }
});

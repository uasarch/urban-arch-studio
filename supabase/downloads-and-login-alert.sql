-- Urban Arch Studio client portal: login alerts, and the "client can download drawings" switch.
-- Paste all of this into Supabase -> SQL Editor -> New query, and click Run. Safe to run again.
-- Run it after setup.sql, enquiries.sql and enquiry-alert.sql.
--
-- 1. LOGIN ALERTS. When a client logs in (or comes back while still logged in), the portal calls portal_visit().
--    The database notes who it was and when, and calls the Edge Function "enquiry-alert", which emails the studio.
--    At most one note, and so one email, per client per hour. Staff using "View as client" are never noted.
-- 2. DRAWINGS SWITCH. The staff page can turn off drawing downloads for a project. The portal hides its download
--    buttons, and the rule below also stops CAD and other files that can't be viewed in a browser from being
--    fetched at all. PDFs and images stay readable, because the client can still view them.

-- ---------- 1. Login alerts ----------
create table if not exists public.portal_visits (
  id              bigint generated always as identity primary key,
  client_username text not null references public.clients(username) on update cascade on delete cascade,
  visited_at      timestamptz not null default now(),
  alerted_at      timestamptz -- when the email went out (empty = not yet)
);
create index if not exists portal_visits_client on public.portal_visits (client_username, visited_at desc);

alter table public.portal_visits enable row level security;
revoke all on public.portal_visits from anon, authenticated;
grant select on public.portal_visits to authenticated; -- the policy below limits this to staff
grant select, update on public.portal_visits to service_role;

drop policy if exists "staff see visits" on public.portal_visits;
create policy "staff see visits" on public.portal_visits
  for select to authenticated using ((select public.is_staff()));

-- the only way to add a visit: the login itself says who it is, so nobody can note a visit for someone else
create or replace function public.portal_visit() returns void
language plpgsql security definer set search_path = '' as $$
declare
  me text := public.my_username();
begin
  if me is null then return; end if; -- not a client login
  perform pg_advisory_xact_lock(hashtext('portal_visit:' || me)); -- two tabs at once count as one visit
  if exists (select 1 from public.portal_visits v where v.client_username = me and v.visited_at > now() - interval '1 hour') then
    return;
  end if;
  insert into public.portal_visits (client_username) values (me);
end $$;
revoke all on function public.portal_visit() from public, anon;
grant execute on function public.portal_visit() to authenticated;

create extension if not exists pg_net with schema extensions;

create or replace function public.portal_visit_alert() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://jizzfigopbpootrshmrv.supabase.co/functions/v1/enquiry-alert',
    headers := '{"Content-Type": "application/json", "apikey": "sb_publishable_leh_7NxWqQAReN6Ru7puCQ_Y83I9CBt"}'::jsonb,
    body := '{}'::jsonb
  );
  return null;
exception when others then
  return null; -- an email problem never gets in the client's way
end $$;
revoke all on function public.portal_visit_alert() from public, anon, authenticated;

drop trigger if exists portal_visit_alert on public.portal_visits;
create trigger portal_visit_alert after insert on public.portal_visits
  for each statement execute function public.portal_visit_alert();

-- ---------- 2. Drawings switch ----------
drop policy if exists "clients see own drawings" on storage.objects;
create policy "clients see own drawings" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'drawings'
    and exists (
      select 1 from public.projects p
      where p.id = (storage.foldername(name))[1]
        and p.client_username = (select public.my_username())
        and (coalesce(p.data -> 'project' ->> 'noDrawDl', 'false') <> 'true'
             or name ~* '\.(pdf|jpe?g|png|webp|gif|svg)$')
    )
  );

-- Should show one row: ready = true
select to_regclass('public.portal_visits') is not null as ready;

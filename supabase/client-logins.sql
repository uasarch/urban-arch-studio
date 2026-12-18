-- Urban Arch Studio client portal: client login notifications, and the "client can download drawings" switch.
-- Paste all of this into Supabase -> SQL Editor -> New query, and click Run (after setup.sql). Safe to run again.
--
-- 1. CLIENT LOGINS. When a client logs in (or comes back while still logged in), the portal calls portal_visit().
--    The database notes who it was and when, and the staff page shows it under Notifications. At most one note per
--    client per hour. Staff using "View as client" are never noted. No email is sent.
-- 2. DRAWINGS SWITCH. The staff page can turn off drawing downloads for a project. The portal hides its download
--    buttons, and the rule below also stops CAD and other files that can't be viewed in a browser from being
--    fetched at all. PDFs and images stay readable, because the client can still view them.

-- ---------- 1. Client logins ----------
create table if not exists public.portal_visits (
  id              bigint generated always as identity primary key,
  client_username text not null references public.clients(username) on update cascade on delete cascade,
  visited_at      timestamptz not null default now(),
  seen_at         timestamptz -- when the studio saw it under Notifications (empty = new)
);
create index if not exists portal_visits_client on public.portal_visits (client_username, visited_at desc);

alter table public.portal_visits enable row level security;
revoke all on public.portal_visits from anon, authenticated;
grant select, update (seen_at) on public.portal_visits to authenticated; -- the policies below limit this to staff

drop policy if exists "staff see visits" on public.portal_visits;
create policy "staff see visits" on public.portal_visits
  for select to authenticated using ((select public.is_staff()));

drop policy if exists "staff mark visits seen" on public.portal_visits;
create policy "staff mark visits seen" on public.portal_visits
  for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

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

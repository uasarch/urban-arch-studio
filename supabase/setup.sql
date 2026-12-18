-- Urban Arch Studio client portal: database setup.
-- Paste all of this into Supabase -> SQL Editor -> New query, and click Run. Safe to run again.
--
-- Who can see what (Row Level Security):
--   * studio staff (listed in public.staff) can read and change everything;
--   * a client can only read their own login and their own projects and site photos;
--   * anyone not logged in sees nothing.
-- Logins are Supabase Auth users. A username "sharma" is stored as the email
-- "sharma@portal.urbanarchstudio.in" (no email is ever sent to it).

-- ---------- Tables ----------
create table if not exists public.staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name    text not null default ''
);

create table if not exists public.clients (
  username   text primary key check (username ~ '^[a-z0-9][a-z0-9._-]{1,39}$'),
  user_id    uuid unique references auth.users(id) on delete set null,
  name       text not null default '',
  created_at timestamptz not null default now()
);

-- One row per project. "data" holds the project exactly as the portal uses it:
-- { project: {...}, stages: [...], boq: [...], payments: [...], updates: [...] }
create table if not exists public.projects (
  id              text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,80}$'),
  client_username text not null references public.clients(username) on update cascade,
  data            jsonb not null default '{}'::jsonb,
  updated_at      timestamptz not null default now()
);
create index if not exists projects_client_idx on public.projects (client_username);

-- ---------- Helpers used by the rules ----------
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

create or replace function public.my_username() returns text
language sql stable security definer set search_path = '' as $$
  select username from public.clients where user_id = auth.uid();
$$;

-- ---------- Rules ----------
alter table public.staff    enable row level security;
alter table public.clients  enable row level security;
alter table public.projects enable row level security;

revoke all on public.staff, public.clients, public.projects from anon;
-- logged-in users may use the tables; the policies below still limit them to their own rows
grant usage on schema public to authenticated;
grant select on public.staff to authenticated;
grant select, insert, update, delete on public.clients, public.projects to authenticated;
grant execute on function public.is_staff(), public.my_username() to authenticated;
-- the manage-client server function works as service_role (it skips the policies, but still needs access)
grant usage on schema public to service_role;
grant all on public.staff, public.clients, public.projects to service_role;
grant execute on function public.is_staff(), public.my_username() to service_role;

drop policy if exists "staff see themselves" on public.staff;
create policy "staff see themselves" on public.staff
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "staff manage clients" on public.clients;
create policy "staff manage clients" on public.clients
  for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

drop policy if exists "client sees own login" on public.clients;
create policy "client sees own login" on public.clients
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "staff manage projects" on public.projects;
create policy "staff manage projects" on public.projects
  for all to authenticated
  using ((select public.is_staff())) with check ((select public.is_staff()));

drop policy if exists "client sees own projects" on public.projects;
create policy "client sees own projects" on public.projects
  for select to authenticated using (client_username = (select public.my_username()));

-- ---------- Site photos (private storage; files live under <project id>/...) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-photos', 'site-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "staff manage site photos" on storage.objects;
create policy "staff manage site photos" on storage.objects
  for all to authenticated
  using (bucket_id = 'site-photos' and (select public.is_staff()))
  with check (bucket_id = 'site-photos' and (select public.is_staff()));

drop policy if exists "clients see own site photos" on storage.objects;
create policy "clients see own site photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'site-photos'
    and exists (
      select 1 from public.projects p
      where p.id = (storage.foldername(name))[1]
        and p.client_username = (select public.my_username())
    )
  );

-- ---------- Drawings (private storage; files live under <project id>/...) ----------
-- Any file type (PDF, DWG, DXF, JPG...), up to 50 MB each (the free plan's limit per file).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('drawings', 'drawings', false, 52428800, null)
on conflict (id) do nothing;

drop policy if exists "staff manage drawings" on storage.objects;
create policy "staff manage drawings" on storage.objects
  for all to authenticated
  using (bucket_id = 'drawings' and (select public.is_staff()))
  with check (bucket_id = 'drawings' and (select public.is_staff()));

drop policy if exists "clients see own drawings" on storage.objects;
create policy "clients see own drawings" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'drawings'
    and exists (
      select 1 from public.projects p
      where p.id = (storage.foldername(name))[1]
        and p.client_username = (select public.my_username())
        -- downloads turned off on the staff page: only files that can be viewed in the browser
        and (coalesce(p.data -> 'project' ->> 'noDrawDl', 'false') <> 'true'
             or name ~* '\.(pdf|jpe?g|png|webp|gif|svg)$')
    )
  );

-- ---------- BOQ approvals ----------
-- In their own file: run supabase/boq-approvals.sql after this one.

-- ---------- Client login alerts ----------
-- In their own file: supabase/downloads-and-login-alert.sql.

-- ---------- Daily check-in ----------
-- The free plan pauses a project after 7 days without activity. A GitHub job calls this once a day
-- (.github/workflows/keep-supabase-awake.yml). It only returns the time, so it is safe to leave open.
create or replace function public.keep_alive() returns timestamptz
language sql stable set search_path = '' as $$ select now(); $$;
grant usage on schema public to anon;
grant execute on function public.keep_alive() to anon;

-- ---------- Studio staff login ----------
-- First create the user in Authentication -> Users -> Add user -> Create new user:
--   email: studio@portal.urbanarchstudio.in   password: (your choice)   Auto Confirm User: on
-- This line then marks that login as studio staff. (Log in on the staff page with username "studio".)
insert into public.staff (user_id, name)
select id, 'Studio' from auth.users where email = 'studio@portal.urbanarchstudio.in'
on conflict (user_id) do nothing;

-- Shows whether the staff login was found (should say 1).
select count(*) as staff_logins from public.staff;

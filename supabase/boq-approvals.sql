-- Urban Arch Studio client portal: BOQ approvals.
-- Paste all of this into Supabase -> SQL Editor -> New query, and click Run (after setup.sql). Safe to run again.
--
-- A client approves their project's BOQ from the portal. Each approval is one row here, holding a frozen copy
-- of the BOQ as it was approved. Rows can only be added: nobody can change or delete one from the website,
-- staff included (they go only when the whole project is deleted). The database itself fills in who approved,
-- when (server time), the version number and the GST, and refuses an approval if the BOQ has changed since
-- the client's page loaded it, so a row always matches what the client saw.

create table if not exists public.boq_approvals (
  id              uuid primary key default gen_random_uuid(),
  project_id      text not null references public.projects(id) on delete cascade,
  version         integer not null,
  boq             jsonb not null,
  gst             numeric,
  client_username text not null,
  signed_name     text not null check (char_length(btrim(signed_name)) between 2 and 80),
  approved_at     timestamptz not null default now(),
  unique (project_id, version)
);

-- fills in the trusted parts of a new approval, and checks it is the BOQ the client is shown now
create or replace function public.boq_approval_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me  text := public.my_username();
  cur jsonb;
begin
  select p.data into cur from public.projects p
   where p.id = new.project_id and p.client_username = me
   for update; -- one approval at a time per project, so version numbers never clash
  if me is null or cur is null then
    raise exception 'Only the client of this project can approve its BOQ' using errcode = '42501';
  end if;
  if coalesce(cur -> 'boq', '[]'::jsonb) <> new.boq then
    raise exception 'BOQ_CHANGED: the BOQ was updated after this page was opened';
  end if;
  new.client_username := me;
  new.signed_name     := btrim(new.signed_name);
  new.approved_at     := now();
  new.gst             := case when jsonb_typeof(cur -> 'project' -> 'gst') = 'number' then (cur -> 'project' ->> 'gst')::numeric end;
  new.version         := coalesce((select max(a.version) from public.boq_approvals a where a.project_id = new.project_id), 0) + 1;
  return new;
end $$;
revoke all on function public.boq_approval_stamp() from public, anon, authenticated;

drop trigger if exists boq_approval_stamp on public.boq_approvals;
create trigger boq_approval_stamp before insert on public.boq_approvals
  for each row execute function public.boq_approval_stamp();

alter table public.boq_approvals enable row level security;
revoke all on public.boq_approvals from anon;
grant select, insert on public.boq_approvals to authenticated; -- no update or delete for anyone
grant all on public.boq_approvals to service_role;

drop policy if exists "staff see approvals" on public.boq_approvals;
create policy "staff see approvals" on public.boq_approvals
  for select to authenticated using ((select public.is_staff()));

drop policy if exists "client sees own approvals" on public.boq_approvals;
create policy "client sees own approvals" on public.boq_approvals
  for select to authenticated using (exists (
    select 1 from public.projects p where p.id = project_id and p.client_username = (select public.my_username())));

drop policy if exists "client approves own project" on public.boq_approvals;
create policy "client approves own project" on public.boq_approvals
  for insert to authenticated with check (exists (
    select 1 from public.projects p where p.id = project_id and p.client_username = (select public.my_username())));

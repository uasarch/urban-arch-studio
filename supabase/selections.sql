-- Urban Arch Studio client portal: selections (the client chooses between options for a material, light, fitting...).
-- Paste all of this into Supabase -> SQL Editor -> New query, and click Run (after setup.sql). Safe to run again.
--
-- The options are entered on the staff page (Selections tab) and kept in the project's own row. Each choice a client
-- confirms is one row here, with a frozen copy of the options as they were shown. Choices can only be added: nobody can
-- change or delete one from the website, staff included (they go only when the whole project is deleted). To let a client
-- choose again, the studio presses "Ask again", which starts a new round. The database itself fills in who chose, when
-- (server time) and the round, and refuses a choice if the options changed since the client's page loaded them.

create table if not exists public.selection_choices (
  id              uuid primary key default gen_random_uuid(),
  project_id      text not null references public.projects(id) on delete cascade,
  selection_id    text not null,
  round           integer not null,
  selection       jsonb not null,
  option_id       text not null,
  note            text check (char_length(note) <= 1000),
  client_username text not null,
  signed_name     text not null check (char_length(btrim(signed_name)) between 2 and 80),
  chosen_at       timestamptz not null default now(),
  seen_at         timestamptz, -- when the studio saw it under Notifications (empty = new)
  unique (project_id, selection_id, round)
);

-- fills in the trusted parts of a new choice, and checks it against the options the client is shown now
create or replace function public.selection_choice_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  me  text := public.my_username();
  cur jsonb;
  sel jsonb;
begin
  select p.data into cur from public.projects p
   where p.id = new.project_id and p.client_username = me
   for update; -- one at a time per project, so the options can't change halfway
  if me is null or cur is null then
    raise exception 'Only the client of this project can choose' using errcode = '42501';
  end if;
  if jsonb_typeof(cur -> 'selections') = 'array' then
    select s into sel from jsonb_array_elements(cur -> 'selections') s where s ->> 'id' = new.selection_id limit 1;
  end if;
  if sel is null or sel is distinct from new.selection then
    raise exception 'SELECTION_CHANGED: the options were updated after this page was opened';
  end if;
  if not exists (select 1 from jsonb_array_elements(sel -> 'opts') o where o ->> 'id' = new.option_id) then
    raise exception 'This option is not in the selection';
  end if;
  new.round           := coalesce((sel ->> 'round')::integer, 1);
  new.client_username := me;
  new.signed_name     := btrim(new.signed_name);
  new.note            := nullif(btrim(new.note), '');
  new.chosen_at       := now();
  new.seen_at         := null;
  return new;
end $$;
revoke all on function public.selection_choice_stamp() from public, anon, authenticated;

drop trigger if exists selection_choice_stamp on public.selection_choices;
create trigger selection_choice_stamp before insert on public.selection_choices
  for each row execute function public.selection_choice_stamp();

alter table public.selection_choices enable row level security;
revoke all on public.selection_choices from anon, authenticated;
grant select, insert, update (seen_at) on public.selection_choices to authenticated; -- the policies below limit these
grant all on public.selection_choices to service_role;

drop policy if exists "staff see choices" on public.selection_choices;
create policy "staff see choices" on public.selection_choices
  for select to authenticated using ((select public.is_staff()));

drop policy if exists "staff mark choices seen" on public.selection_choices;
create policy "staff mark choices seen" on public.selection_choices
  for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

drop policy if exists "client sees own choices" on public.selection_choices;
create policy "client sees own choices" on public.selection_choices
  for select to authenticated using (exists (
    select 1 from public.projects p where p.id = project_id and p.client_username = (select public.my_username())));

drop policy if exists "client chooses on own project" on public.selection_choices;
create policy "client chooses on own project" on public.selection_choices
  for insert to authenticated with check (exists (
    select 1 from public.projects p where p.id = project_id and p.client_username = (select public.my_username())));

-- should say: ready = true
select to_regclass('public.selection_choices') is not null as ready;

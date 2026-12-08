-- Website enquiries: the "Start a project" and "Careers" forms on contact.html save here, and the
-- studio reads them on the staff page (admin.html → Enquiries).
-- Run once in Supabase → SQL Editor, after setup.sql. Running it again is safe.
--
-- Anyone visiting the website may ADD an enquiry, but only staff can read, update or delete them.
-- A visitor can't read anything back, not even their own message.

create table if not exists public.enquiries (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('project', 'job')),
  name        text not null check (char_length(name) between 1 and 120),
  email       text not null check (char_length(email) between 3 and 200 and email like '%_@_%'),
  phone       text check (char_length(phone) <= 40),
  message     text check (char_length(message) <= 5000),
  details     jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object' and pg_column_size(details) < 8000),
  page        text check (char_length(page) <= 300),
  status      text not null default 'new' check (status in ('new', 'replied', 'closed')),
  created_at  timestamptz not null default now()
);
create index if not exists enquiries_created on public.enquiries (created_at desc);

-- A visitor can't choose the time or the status, and a flood of messages is refused.
create or replace function public.enquiry_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    new.status := 'new';
    new.created_at := now();
    if (select count(*) from public.enquiries where created_at > now() - interval '10 minutes') >= 30 then
      raise exception 'TOO_MANY' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists enquiry_stamp on public.enquiries;
create trigger enquiry_stamp before insert on public.enquiries
  for each row execute function public.enquiry_stamp();

alter table public.enquiries enable row level security;
grant insert on public.enquiries to anon, authenticated;
grant select, update, delete on public.enquiries to authenticated;

drop policy if exists "anyone can send an enquiry" on public.enquiries;
create policy "anyone can send an enquiry" on public.enquiries
  for insert to anon, authenticated with check (true);

drop policy if exists "staff read enquiries" on public.enquiries;
create policy "staff read enquiries" on public.enquiries
  for select to authenticated using ((select public.is_staff()));

drop policy if exists "staff update enquiries" on public.enquiries;
create policy "staff update enquiries" on public.enquiries
  for update to authenticated using ((select public.is_staff())) with check ((select public.is_staff()));

drop policy if exists "staff delete enquiries" on public.enquiries;
create policy "staff delete enquiries" on public.enquiries
  for delete to authenticated using ((select public.is_staff()));

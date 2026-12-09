-- Email alerts for website enquiries: after a new enquiry is saved, the database calls the Edge Function
-- "enquiry-alert" (supabase/enquiry-alert.ts), which emails it to the studio.
-- Run once in Supabase → SQL Editor, after enquiries.sql and after the function is deployed.
-- Running it again is safe.

-- when the alert email went out (empty = not yet)
alter table public.enquiries add column if not exists alerted_at timestamptz;

-- a visitor can't mark their own enquiry as already emailed
create or replace function public.enquiry_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then
    new.status := 'new';
    new.created_at := now();
    new.alerted_at := null;
    if (select count(*) from public.enquiries where created_at > now() - interval '10 minutes') >= 30 then
      raise exception 'TOO_MANY' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

-- the Edge Function reads and marks enquiries with the project's secret key
grant select, update on public.enquiries to service_role;

-- pg_net lets the database make a web request; it is sent after the enquiry is saved,
-- so a slow or failed email never stops an enquiry from being saved
create extension if not exists pg_net with schema extensions;

create or replace function public.enquiry_alert() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://jizzfigopbpootrshmrv.supabase.co/functions/v1/enquiry-alert',
    headers := '{"Content-Type": "application/json", "apikey": "sb_publishable_leh_7NxWqQAReN6Ru7puCQ_Y83I9CBt"}'::jsonb,
    body := '{}'::jsonb
  );
  return null;
exception when others then
  return null; -- never block saving an enquiry
end $$;

drop trigger if exists enquiry_alert on public.enquiries;
create trigger enquiry_alert after insert on public.enquiries
  for each statement execute function public.enquiry_alert();

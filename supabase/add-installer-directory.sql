-- Installer directory with WSIB certificates, and a cash part agreed as a percentage.
-- Paste into Supabase → SQL Editor → Run, all of it, after add-payments.sql and fix-cash-no-hst.sql.
-- Safe to run more than once. Nothing already entered changes, except that each installer already on a job
-- is linked to a directory entry made from it (one entry per name).
--
--   installer_profiles          each installer once: name, company, contact, expertise, HST #, WSIB #, WSIB expiry,
--                               and the current WSIB certificate (photo or PDF) kept in the private "invoices" bucket
--   installers.profile_id       the directory entry a job's installer was picked from
--   installers.agreed_cash_pct  the cash part as a percentage of the agreed amount (e.g. 30), when agreed that way

create table if not exists installer_profiles (
  id text primary key,
  name text not null default '',
  company text, phone text, email text, address text,
  expertise text,                     -- what they do, e.g. ACM panels, siding, flashing
  hst_no text,
  wsib_no text, wsib_expiry date,
  wsib_path text, wsib_name text, wsib_mime text,
  note text,
  active boolean not null default true,
  created_at timestamptz default now(), created_by text default (auth.jwt() ->> 'email')
);
alter table installers add column if not exists profile_id text references installer_profiles(id) on delete set null;
alter table installers add column if not exists agreed_cash_pct numeric;
alter table installer_profiles add column if not exists expertise text;
create index if not exists installers_profile on installers(profile_id);

-- Same access as jobs: people with Jobs access see the directory, people who can edit jobs can change it.
grant select, insert, update, delete on installer_profiles to authenticated;
alter table installer_profiles enable row level security;
do $$ begin
  execute 'drop policy if exists read_members on installer_profiles';
  execute 'drop policy if exists write_editors on installer_profiles';
  if to_regprocedure('public.can_read(text)') is not null then
    execute 'create policy read_members on installer_profiles for select to authenticated using (can_read(''jobs''))';
    execute 'create policy write_editors on installer_profiles for all to authenticated using (can_write(''jobs'')) with check (can_write(''jobs''))';
  else
    execute 'create policy read_members on installer_profiles for select to authenticated using (is_member())';
    execute 'create policy write_editors on installer_profiles for all to authenticated using (can_edit()) with check (can_edit())';
  end if;
end $$;

-- Fill the directory from the installers already on jobs: one entry per name (the most recent details win),
-- and link each job's installer to it. Installers with no name are left as they are.
insert into installer_profiles (id, name, company, phone, email, hst_no, wsib_no)
select 'ipf' || substr(md5(lower(trim(i.name))), 1, 12), trim(i.name), i.company, i.phone, i.email, i.hst_no, i.wsib
from (select distinct on (lower(trim(name))) * from installers where trim(coalesce(name, '')) <> ''
      order by lower(trim(name)), created_at desc nulls last) i
on conflict (id) do nothing;
update installers set profile_id = 'ipf' || substr(md5(lower(trim(name))), 1, 12)
where profile_id is null and trim(coalesce(name, '')) <> ''
  and exists (select 1 from installer_profiles p where p.id = 'ipf' || substr(md5(lower(trim(installers.name))), 1, 12));

-- Changes show up on an open page without a refresh.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'installer_profiles') then
    alter publication supabase_realtime add table installer_profiles;
  end if;
end $$;

notify pgrst, 'reload schema';

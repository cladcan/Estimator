-- Client payments, the agreed cash / non-cash split, holdback, and how each cost was paid.
-- Paste into Supabase → SQL Editor → Run, after schema.sql (and add-team-access.sql if you use it).
-- Safe to run more than once. Nothing already entered changes.
--
-- How the money is recorded
--   jobs.cash_agreed   the part of the price (before HST) the client agreed to pay in cash.
--                      null or 0 = nothing agreed in cash. The rest is paid by cheque, e-transfer or card.
--                      HST applies to both parts the same way; the app shows each part with HST.
--   jobs.holdback_pct  the holdback the client keeps until it is released (10 under the
--                      Ontario Construction Act). null = no holdback on this job.
--   payments           every amount received from the client and how it was paid. amount is what
--                      was received, HST included; hst is the HST part of it at the job's tax rate.
--   costs.method       how a cost was paid: cash, cheque, etransfer, card, account or other.
--   attachments.payment_id  a receipt photo kept with a client payment.
--
-- The project record
--   jobs.start_date, jobs.closed_date   the real start and closing (completion) dates on site.
--   jobs.site_address, client_phone, client_email, record_notes
--   installers          who installed the job: name, company, contact, HST #, WSIB clearance,
--                       what was agreed (amount, HST included or not, basis such as "$3.25/SF").
--   installer_payments  every payment made to an installer: date, amount, HST part, method, reference.
--   attachments.installer_payment_id  a receipt or invoice kept with an installer payment.

alter table jobs add column if not exists cash_agreed numeric;
alter table jobs add column if not exists holdback_pct numeric;
alter table costs add column if not exists method text;
alter table jobs add column if not exists start_date date;
alter table jobs add column if not exists closed_date date;
alter table jobs add column if not exists site_address text;
alter table jobs add column if not exists client_phone text;
alter table jobs add column if not exists client_email text;
alter table jobs add column if not exists record_notes text;

create table if not exists payments (
  id text primary key,
  job_id text not null references jobs(id) on delete cascade,
  date date not null default current_date,
  amount numeric not null default 0,                 -- received, HST included
  hst numeric not null default 0,                    -- the HST part of amount
  method text not null default 'etransfer' check (method in ('cash','cheque','etransfer','card','other')),
  kind text not null default 'progress' check (kind in ('deposit','progress','final','change_order','holdback','other')),
  ref text,                                          -- cheque #, e-transfer reference or receipt #
  note text,
  created_at timestamptz default now(), created_by text default (auth.jwt() ->> 'email')
);
create index if not exists payments_job on payments(job_id);

create table if not exists installers (
  id text primary key,
  job_id text not null references jobs(id) on delete cascade,
  pos numeric not null default 0,
  name text not null default '',
  company text, phone text, email text,
  hst_no text,                                       -- HST registration number, if they charge HST
  wsib text,                                         -- WSIB clearance certificate # / expiry
  agreed numeric,                                    -- amount agreed for this job
  agreed_tax_in boolean not null default false,      -- true = agreed amount includes HST
  basis text,                                        -- how it was agreed, e.g. "$3.25/SF" or "lump sum"
  start_date date, end_date date,
  note text,
  created_at timestamptz default now(), created_by text default (auth.jwt() ->> 'email')
);
create index if not exists installers_job on installers(job_id);

create table if not exists installer_payments (
  id text primary key,
  job_id text not null references jobs(id) on delete cascade,
  installer_id text not null references installers(id) on delete cascade,
  date date not null default current_date,
  amount numeric not null default 0,                 -- paid, HST included if they charged it
  hst numeric not null default 0,                    -- the HST part of amount
  method text not null default 'etransfer' check (method in ('cash','cheque','etransfer','card','other')),
  ref text, note text,
  created_at timestamptz default now(), created_by text default (auth.jwt() ->> 'email')
);
create index if not exists installer_payments_job on installer_payments(job_id);

alter table attachments add column if not exists payment_id text references payments(id) on delete cascade;
alter table attachments add column if not exists installer_payment_id text references installer_payments(id) on delete cascade;

-- Same access as the rest of a job: Jobs "view" can read, Jobs "edit" can change.
do $$ declare t text; begin
  foreach t in array array['payments','installers','installer_payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists read_members on %I', t);
    execute format('drop policy if exists write_editors on %I', t);
    if to_regprocedure('public.can_read(text)') is not null then
      execute format('create policy read_members on %I for select to authenticated using (can_read(''jobs''))', t);
      execute format('create policy write_editors on %I for all to authenticated using (can_write(''jobs'')) with check (can_write(''jobs''))', t);
    else
      execute format('create policy read_members on %I for select to authenticated using (is_member())', t);
      execute format('create policy write_editors on %I for all to authenticated using (can_edit()) with check (can_edit())', t);
    end if;
    execute format('grant select, insert, update, delete on %I to authenticated', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;

-- Live updates on the job page.
do $$ declare t text; begin
  foreach t in array array['payments','installers','installer_payments'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

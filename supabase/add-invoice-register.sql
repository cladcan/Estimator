-- Every invoice of a job in one place: invoices sent to the client and invoices received from
-- suppliers, installers, designers, subtrades or anyone else.
-- Paste into Supabase → SQL Editor → Run, after add-payments.sql and add-payment-photos.sql.
-- Safe to run more than once. Nothing already entered is lost.
--
-- invoices                one row per invoice.
--   direction             'sent' (to the client) or 'received' (from someone we pay).
--   kind                  who it is from or to: client, supplier, installer, designer, subtrade, other.
--   party                 the name of the client, supplier, installer, designer...
--   installer_id          the installer on this job it came from, if any.
--   number, date, due_date
--   amount, hst           the amount before HST and the HST on it. Total = amount + hst.
--   status, paid_date     unpaid, partial, paid, or cancelled (left out of every total).
--   cost_id, for_design   where a received invoice is already counted in the job's actual cost:
--                         a cost entry on a line, or the design cost. An invoice is only a record:
--                         it never adds to the actual cost itself, so nothing is counted twice.
-- attachments.invoice_id  the photos and PDFs of an invoice.
--
-- Files added earlier under "Invoices & receipts" become received invoices, with their supplier,
-- invoice #, date, amount and cost entry carried over.

create table if not exists invoices (
  id text primary key,
  job_id text not null references jobs(id) on delete cascade,
  direction text not null default 'received' check (direction in ('sent','received')),
  kind text not null default 'supplier' check (kind in ('client','supplier','installer','designer','subtrade','other')),
  party text,
  installer_id text references installers(id) on delete set null,
  number text,
  date date default current_date,
  due_date date,
  amount numeric not null default 0,                 -- before HST
  hst numeric not null default 0,                    -- HST on the invoice
  status text not null default 'unpaid' check (status in ('unpaid','partial','paid','cancelled')),
  paid_date date,
  cost_id text references costs(id) on delete set null,
  for_design boolean not null default false,
  note text,
  created_at timestamptz default now(), created_by text default (auth.jwt() ->> 'email')
);
create index if not exists invoices_job on invoices(job_id);

alter table attachments add column if not exists invoice_id text references invoices(id) on delete cascade;

-- Same access as the rest of a job: Jobs "view" can read, Jobs "edit" can change.
do $$ begin
  alter table invoices enable row level security;
  drop policy if exists read_members on invoices;
  drop policy if exists write_editors on invoices;
  if to_regprocedure('public.can_read(text)') is not null then
    create policy read_members on invoices for select to authenticated using (can_read('jobs'));
    create policy write_editors on invoices for all to authenticated using (can_write('jobs')) with check (can_write('jobs'));
  else
    create policy read_members on invoices for select to authenticated using (is_member());
    create policy write_editors on invoices for all to authenticated using (can_edit()) with check (can_edit());
  end if;
  grant select, insert, update, delete on invoices to authenticated;
  revoke all on invoices from anon;
end $$;

-- Files already kept under "Invoices & receipts" (not the cheque photos of a payment or the design cost)
-- each become a received invoice. Run again, nothing is copied twice.
insert into invoices (id, job_id, direction, kind, party, number, date, amount, hst, status, cost_id, note, created_at, created_by)
select 'inv_' || a.id, a.job_id, 'received', 'supplier', a.supplier, a.invoice_no, coalesce(a.date, a.created_at::date),
       coalesce(a.amount, 0), 0, 'paid', a.cost_id, a.note, a.created_at, a.created_by
from attachments a
where a.invoice_id is null and a.payment_id is null and a.installer_payment_id is null
  and not coalesce(a.for_design, false) and coalesce(a.source, '') <> 'payment-photo'
on conflict (id) do nothing;
update attachments a set invoice_id = 'inv_' || a.id
where a.invoice_id is null and exists (select 1 from invoices i where i.id = 'inv_' || a.id);

-- Live updates on the job page.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'invoices') then
    alter publication supabase_realtime add table invoices;
  end if;
end $$;

notify pgrst, 'reload schema';

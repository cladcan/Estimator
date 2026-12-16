-- Cash carries no HST.
-- Paste into Supabase → SQL Editor → Run, all of it. Safe to run more than once (the second run changes nothing).
--
-- From now on the app saves every cash payment with an HST part of 0 and counts it in full.
-- This brings the payments and costs already entered in line:
--   1. client payments in cash:      HST part set to 0 (the amount received stays as typed)
--   2. installer payments in cash:   HST part set to 0, so the whole amount counts in the actual cost
--   3. costs paid in cash:           the tax that was taken out is put back into the amount, tax set to 0,
--                                    so the whole amount counts in the actual cost
--
-- Look first (optional): what will change
--   select 'client' as what, count(*), sum(hst) from payments where method = 'cash' and hst <> 0
--   union all select 'installer', count(*), sum(hst) from installer_payments where method = 'cash' and hst <> 0
--   union all select 'cost', count(*), sum(tax) from costs where method = 'cash' and coalesce(tax, 0) <> 0;

begin;
update payments set hst = 0 where method = 'cash' and hst <> 0;
update installer_payments set hst = 0 where method = 'cash' and hst <> 0;
update costs set amount = amount + tax, tax = 0, tax_in = false where method = 'cash' and coalesce(tax, 0) <> 0;
commit;

-- Each agreement says how it is paid: all with HST, all in cash (no HST), or part cash.
--   jobs.cash_all            true = the whole price is agreed in cash (jobs.cash_agreed is the cash part otherwise)
--   installers.agreed_cash   the part of the agreed amount to be paid in cash. null/0 = none.
--   installers.cash_all      true = all of it in cash
--   invoices.cash_part       received invoices: the part paid in cash, with no HST on it
--   invoices.cash_all        true = all of it paid in cash
alter table jobs add column if not exists cash_all boolean not null default false;
alter table installers add column if not exists agreed_cash numeric;
alter table installers add column if not exists cash_all boolean not null default false;
alter table invoices add column if not exists cash_part numeric;
alter table invoices add column if not exists cash_all boolean not null default false;
notify pgrst, 'reload schema';

-- Lets a job record that its agreed cash part carries no HST.
-- Paste into Supabase → SQL Editor → Run, after add-payments.sql. Safe to run more than once.
--   jobs.cash_no_hst  true = the cash part (jobs.cash_agreed) was agreed with no HST on it;
--                     only the rest of the price carries HST. false/null = HST on both parts.
alter table jobs add column if not exists cash_no_hst boolean not null default false;
notify pgrst, 'reload schema';

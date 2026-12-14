-- What each project is tracked by, kept for reporting (the Report page).
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once. Nothing already entered changes.
--   jobs.contract_signed  the day the client signed the contract (the contract amount is jobs.contract).
--   jobs.start_date       the actual start on site (not the day the project was started in the app).
--   jobs.closed_date      the actual closing date: when the work was finished.
--   jobs.site_supervisor  who runs the job on site.
--   jobs.invoice_no       our invoice number for the job.
-- start_date and closed_date already exist if add-payments.sql was run; they are repeated so this file works on its own.
-- Payments (date, amount, cash or not, HST part) are already kept in the payments table from add-payments.sql.
alter table jobs add column if not exists contract_signed date;
alter table jobs add column if not exists start_date date;
alter table jobs add column if not exists closed_date date;
alter table jobs add column if not exists site_supervisor text;
alter table jobs add column if not exists invoice_no text;
notify pgrst, 'reload schema';

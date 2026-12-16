-- Say which invoice sent to the client each client payment pays.
-- Paste into Supabase → SQL Editor → Run, after add-payments.sql and add-invoice-register.sql.
-- Safe to run more than once. Nothing already entered changes.
--
-- payments.invoice_id  the sent invoice this payment pays. Deleting the invoice keeps the payment, unlinked.

alter table payments add column if not exists invoice_id text references invoices(id) on delete set null;
create index if not exists payments_invoice on payments(invoice_id);

notify pgrst, 'reload schema';

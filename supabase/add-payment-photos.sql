-- Photos of cheques and bank drafts kept with the money in and out of a job.
-- Paste into Supabase → SQL Editor → Run, after add-payments.sql (and add-team-access.sql if you use it).
-- Safe to run more than once. Nothing already entered changes.
--
-- Photos live in the private "invoices" storage bucket, each with a row in attachments that says what it belongs to:
--   attachments.payment_id            a payment received from the client (already there from add-payments.sql)
--   attachments.installer_payment_id  a payment made to an installer   (already there from add-payments.sql)
--   attachments.cost_id               a cost entry on a line, e.g. labour or a subtrade (already there)
--   attachments.for_design            new: the design cost paid for the project (jobs.design_fee)
-- Only signed-in team members with access to Jobs can see them; only people who can edit Jobs can add or delete them.

alter table attachments add column if not exists for_design boolean not null default false;

-- The files bucket, private, in case it was never made.
insert into storage.buckets (id, name, public) values ('invoices', 'invoices', false) on conflict (id) do nothing;
update storage.buckets set public = false where id = 'invoices';

-- Who can see and change the files: the same people who can see and change jobs.
do $$ declare rd text; wr text; begin
  if to_regprocedure('public.can_read(text)') is not null then
    rd := 'public.can_read(''jobs'')'; wr := 'public.can_write(''jobs'')';
  else
    rd := 'public.is_member()'; wr := 'public.can_edit()';
  end if;
  execute 'drop policy if exists invoices_read on storage.objects';
  execute 'drop policy if exists invoices_insert on storage.objects';
  execute 'drop policy if exists invoices_update on storage.objects';
  execute 'drop policy if exists invoices_delete on storage.objects';
  execute format('create policy invoices_read on storage.objects for select to authenticated using (bucket_id = ''invoices'' and %s)', rd);
  execute format('create policy invoices_insert on storage.objects for insert to authenticated with check (bucket_id = ''invoices'' and %s)', wr);
  execute format('create policy invoices_update on storage.objects for update to authenticated using (bucket_id = ''invoices'' and %s)', wr);
  execute format('create policy invoices_delete on storage.objects for delete to authenticated using (bucket_id = ''invoices'' and %s)', wr);
end $$;

-- New photos show up on an open job page without a refresh.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'attachments') then
    alter publication supabase_realtime add table attachments;
  end if;
end $$;

notify pgrst, 'reload schema';

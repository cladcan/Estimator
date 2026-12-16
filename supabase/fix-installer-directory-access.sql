-- Fix: "permission denied for table installer_profiles".
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once.
-- Lets signed-in team members use the installer list (the row rules still decide who can see or change it),
-- and makes sure WSIB certificates can be uploaded and opened (they live in the private "invoices" bucket).

grant select, insert, update, delete on installer_profiles to authenticated;

-- Row rules: same as jobs (anyone with Jobs access sees the list, people who can edit jobs change it).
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

-- WSIB certificate files: the private "invoices" bucket, same people as jobs.
insert into storage.buckets (id, name, public) values ('invoices', 'invoices', false) on conflict (id) do nothing;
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

notify pgrst, 'reload schema';

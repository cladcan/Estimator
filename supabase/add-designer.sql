-- Who designed each project, and whether the design was done in-house or outsourced.
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once. Nothing already entered changes.
--   jobs.designer           the designer's name (our own designer, or the outside designer / firm).
--   jobs.designer_external  false = in-house (the usual case), true = outsourced to an external designer.
alter table jobs add column if not exists designer text;
alter table jobs add column if not exists designer_external boolean not null default false;
notify pgrst, 'reload schema';

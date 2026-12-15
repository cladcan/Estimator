-- What the designer (in-house or outsourced) is paid for a project, counted in the job's actual cost.
-- Paste into Supabase → SQL Editor → Run. Safe to run more than once. Nothing already entered changes.
-- Also adds the designer columns (jobs.designer, jobs.designer_external), so this one file is all you need.
--   jobs.design_fee  what the designer is paid, before HST. Added to the job's actual cost once the job has started.
--                    Not added to the budget: design is already part of the estimate.
alter table jobs add column if not exists designer text;
alter table jobs add column if not exists designer_external boolean not null default false;
alter table jobs add column if not exists design_fee numeric;
create or replace view job_totals with (security_invoker = true) as
with live_lines as (
  select l.*, s.act_override, s.proj_off from lines l join sections s on s.id = l.section_id
  left join change_orders co on co.id = coalesce(l.co_id, s.co_id)
  where l.kind = 'item' and (coalesce(l.co_id, s.co_id) is null or co.issued is not null)
),
sec as (
  select l.job_id, l.section_id, max(l.act_override) as act_override,
    sum(case when l.of_line is null and not l.proj_only then coalesce(l.budget, 0) else 0 end) as bud,
    sum(case when l.of_line is null and not l.proj_only then l.est_amount else 0 end) as est,
    sum(l.proj_amount) as act
  from live_lines l group by l.job_id, l.section_id
)
select j.id, j.ref, j.name, j.client, j.estimate_no, j.scope, j.started, j.quoted, j.contract,
  case when j.started is not null then coalesce(sum(sec.bud),0) else coalesce(sum(sec.est),0) end as budget,
  case when j.started is not null then coalesce(sum(coalesce(sec.act_override, sec.act)),0) + coalesce(j.design_fee,0) else 0 end as actual,
  j.contract + coalesce((select sum(price) from change_orders c where c.job_id = j.id and c.issued is not null and c.type = 'client'),0) as contract_total
from jobs j left join sec on sec.job_id = j.id group by j.id;
notify pgrst, 'reload schema';

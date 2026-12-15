-- Every payment made for a project counts in its actual cost.
-- Paste into Supabase → SQL Editor → Run, after add-payments.sql, add-design-fee.sql and add-invoice-register.sql.
-- Safe to run more than once. No data changes: only how the totals are added up.
--
-- A started job's actual cost (before HST) is now:
--   the cost entries and actuals on its lines                       (as before)
-- + the design cost, jobs.design_fee                                 (as before)
-- + every payment to an installer, less its HST part                 (new)
-- + every received invoice marked paid that is not matched to a cost
--   entry, the design cost or an installer, before HST               (new)
-- A matched invoice is left out because what it matches is already counted.
--
-- The home page "Project cost by category" counts installer payments as Labour, the design cost as Other,
-- and paid invoices by who they are from: supplier = Material, installer or subtrade = Labour,
-- shipping = Delivery, anyone else = Other.
--
-- Also lets an invoice be from "Shipping / delivery".

alter table invoices drop constraint if exists invoices_kind_check;
alter table invoices add constraint invoices_kind_check check (kind in ('client','supplier','installer','designer','subtrade','shipping','other'));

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
  case when j.started is not null then
    coalesce(sum(coalesce(sec.act_override, sec.act)),0) + coalesce(j.design_fee,0)
    + coalesce((select sum(coalesce(p.amount,0) - coalesce(p.hst,0)) from installer_payments p where p.job_id = j.id),0)
    + coalesce((select sum(coalesce(i.amount,0)) from invoices i where i.job_id = j.id and i.direction = 'received' and i.status = 'paid'
                  and i.cost_id is null and not i.for_design and i.installer_id is null),0)
  else 0 end as actual,
  j.contract + coalesce((select sum(price) from change_orders c where c.job_id = j.id and c.issued is not null and c.type = 'client'),0) as contract_total
from jobs j left join sec on sec.job_id = j.id group by j.id;

create or replace view category_totals with (security_invoker = true) as
with parts as (
  select l.type,
    case when l.of_line is null and not l.proj_only then coalesce(l.budget,0) else 0 end as budget,
    l.proj_amount as actual
  from lines l join jobs j on j.id = l.job_id and j.started is not null
  join sections s on s.id = l.section_id
  left join change_orders co on co.id = coalesce(l.co_id, s.co_id)
  where l.kind = 'item' and (coalesce(l.co_id, s.co_id) is null or co.issued is not null)
  union all
  select 'Labour', 0, coalesce(p.amount,0) - coalesce(p.hst,0)
  from installer_payments p join jobs j on j.id = p.job_id and j.started is not null
  union all
  select 'Other', 0, coalesce(j.design_fee,0) from jobs j where j.started is not null and coalesce(j.design_fee,0) <> 0
  union all
  select case i.kind when 'supplier' then 'Material' when 'installer' then 'Labour' when 'subtrade' then 'Labour' when 'shipping' then 'Delivery' else 'Other' end,
    0, coalesce(i.amount,0)
  from invoices i join jobs j on j.id = i.job_id and j.started is not null
  where i.direction = 'received' and i.status = 'paid' and i.cost_id is null and not i.for_design and i.installer_id is null
)
select type, sum(budget) as budget, sum(actual) as actual from parts group by type;

notify pgrst, 'reload schema';

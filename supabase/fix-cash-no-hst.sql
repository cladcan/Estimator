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

-- Installer payments are tracked in the Installers section. They count in a job's actual cost only when
-- the job has no install labour entered on its install lines (install, installation, access, subtrades
-- sections); when it does, that labour is the installation cost and the payments are not added again.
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
    + case when not exists (select 1 from lines il join sections isec on isec.id = il.section_id
                    where il.job_id = j.id and il.kind = 'item' and il.type = 'Labour' and coalesce(il.proj_amount, 0) <> 0
                      and lower(coalesce(isec.lib, '')) in ('install','installation','access','subtrades'))
           then coalesce((select sum(coalesce(p.amount,0) - coalesce(p.hst,0)) from installer_payments p where p.job_id = j.id),0) else 0 end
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
  where not exists (select 1 from lines il join sections isec on isec.id = il.section_id
                    where il.job_id = j.id and il.kind = 'item' and il.type = 'Labour' and coalesce(il.proj_amount, 0) <> 0
                      and lower(coalesce(isec.lib, '')) in ('install','installation','access','subtrades'))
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

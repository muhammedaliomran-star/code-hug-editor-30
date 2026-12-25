-- المتأخرون الحقيقيون: مبنيون على جدول الأقساط لا على أول قسط للفواتير فقط.
-- سبب الإنشاء: 97% من المديونية أرصدة افتتاحية (لا تواريخ استحقاق في الفواتير)
-- فكان كارت «متأخرون» يعرض صفرًا رغم وجود عملاء متأخرين فعليًا.
-- المصدران:
--   1) جدول أقساط الفواتير المحسوب هندسيًا (نفس منطق calculateInstallmentSchedule):
--      القسط غير المغطى الأول بتاريخ استحقاق معدّي.
--   2) جدول أقساط الأرصدة الافتتاحية customer_legacy_installments.

create or replace function public.get_overdue_customers()
returns table (
  customer_id uuid,
  days_late integer,
  overdue_amount bigint,
  source text
)
language sql
security definer
set search_path = public
stable
as $$
with inv as (
  select
    i.customer_id,
    greatest(0, i.total - i.down_payment)   as credit,
    greatest(0, i.monthly_installment)       as inst,
    greatest(0, i.paid - i.down_payment)     as paid_pool,
    i.first_due_date
  from public.invoices i
  where i.user_id = auth.uid()
    and i.monthly_installment > 0
    and i.paid < i.total
    and greatest(0, i.total - i.down_payment) > 0
    and coalesce(i.deleted, false) = false
    and coalesce(i.archived, false) = false
    and coalesce(i.status, 'pending') <> 'cancelled'
    and i.first_due_date is not null
),
base as (
  select
    v.customer_id,
    v.credit,
    v.inst,
    v.paid_pool,
    floor(v.paid_pool::numeric / nullif(v.inst, 0))::integer as paid_rows,
    v.first_due_date
  from inv v
  where v.paid_pool < v.credit
),
calc as (
  select
    b.customer_id,
    b.credit,
    b.inst,
    b.paid_pool,
    least(b.credit, b.paid_rows * b.inst) as cum_before,
    (b.first_due_date + make_interval(months => b.paid_rows))::date as due0
  from base b
),
invoice_overdue as (
  select
    c.customer_id,
    (current_date - c.due0)::integer as days_late,
    greatest(0, least(c.credit - c.cum_before, c.inst) - (c.paid_pool - c.cum_before)) as overdue_amount,
    'invoice'::text as source
  from calc c
  where c.due0 < current_date
),
legacy_overdue as (
  select
    l.customer_id,
    (current_date - l.due_date)::integer as days_late,
    greatest(l.amount - l.paid_amount, 0) as overdue_amount,
    'legacy'::text as source
  from public.customer_legacy_installments l
  where l.user_id = auth.uid()
    and l.amount > l.paid_amount
    and l.due_date < current_date
)
select
  u.customer_id,
  max(u.days_late)::integer as days_late,
  sum(u.overdue_amount)::bigint as overdue_amount,
  case when count(distinct u.source) > 1 then 'both' else min(u.source) end as source
from (
  select * from invoice_overdue
  union all
  select * from legacy_overdue
) u
where u.days_late > 0
group by u.customer_id;
$$;

revoke all on function public.get_overdue_customers() from public, anon;
grant execute on function public.get_overdue_customers() to authenticated;

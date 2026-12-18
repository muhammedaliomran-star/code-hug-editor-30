-- إصلاح احتساب سداد الحساب القديم مرتين
-- السبب السابق: trigger كان يقلل opening_balance، ثم تُحسب دفعة السداد مرة أخرى
-- كسند قبض مستقل داخل إجمالي المسدد.

create or replace function public.sync_customer_opening_balance_after_legacy_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- opening_balance يمثل أصل الحساب القديم ولا يتغير عند تسجيل دفعة.
  -- الدفعات تُحتسب من customer_legacy_installment_payments/payment_vouchers.
  return new;
end;
$$;

revoke all on function public.sync_customer_opening_balance_after_legacy_payment() from public, anon, authenticated;

-- استرجاع التخفيضات القديمة التي نفذها الـ trigger السابق.
-- يتم ذلك مرة واحدة أثناء تطبيق الـ migration.
update public.customers c
set opening_balance = c.opening_balance + paid.total_paid
from (
  select
    li.customer_id,
    li.user_id,
    coalesce(sum(lp.amount) filter (where lp.voided_at is null), 0)::bigint as total_paid
  from public.customer_legacy_installments li
  join public.customer_legacy_installment_payments lp
    on lp.installment_id = li.id
   and lp.user_id = li.user_id
  group by li.customer_id, li.user_id
) paid
where c.id = paid.customer_id
  and c.user_id = paid.user_id
  and paid.total_paid > 0;


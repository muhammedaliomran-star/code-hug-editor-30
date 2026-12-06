drop function if exists public.record_customer_legacy_paper_payment(
  uuid,
  date,
  date,
  numeric,
  text
);

create or replace function public.record_customer_legacy_paper_payment(
  p_customer_id uuid,
  p_paid_date date,
  p_amount numeric,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.customers;
  v_amount bigint;
  v_row public.customer_legacy_paper_payments;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_customer
  from public.customers
  where id = p_customer_id and user_id = auth.uid();

  if not found then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if p_paid_date is null then
    raise exception 'تاريخ السداد مطلوب';
  end if;

  v_amount := round(coalesce(p_amount, 0) * 100)::bigint;
  if v_amount <= 0 then
    raise exception 'مبلغ السداد يجب أن يكون أكبر من صفر';
  end if;

  insert into public.customer_legacy_paper_payments (
    user_id,
    customer_id,
    paper_month,
    paid_date,
    amount,
    notes
  ) values (
    auth.uid(),
    p_customer_id,
    date_trunc('month', p_paid_date)::date,
    p_paid_date,
    v_amount,
    nullif(trim(p_notes), '')
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'paper_month', v_row.paper_month,
    'paid_date', v_row.paid_date,
    'amount_cents', v_row.amount,
    'notes', v_row.notes
  );
end;
$$;

revoke all
on function public.record_customer_legacy_paper_payment(
  uuid,
  date,
  numeric,
  text
)
from public, anon;

grant execute
on function public.record_customer_legacy_paper_payment(
  uuid,
  date,
  numeric,
  text
)
to authenticated;

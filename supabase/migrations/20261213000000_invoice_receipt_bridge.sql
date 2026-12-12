-- Atomically record a customer invoice payment and its linked receipt voucher.
-- The invoice payment owns the treasury movement; the voucher is only the receipt view.

create or replace function public.record_invoice_payment_with_voucher(
  p_invoice_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_paid_at timestamptz default now(),
  p_payment_method text default 'cash',
  p_account_id text default null,
  p_description text default null,
  p_payment_id uuid default gen_random_uuid(),
  p_voucher_id uuid default gen_random_uuid()
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment jsonb;
  v_voucher public.payment_vouchers;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if not exists (
    select 1 from public.customers
    where id = p_customer_id and user_id = auth.uid()
  ) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  v_payment := public.record_invoice_payment(
    p_invoice_id,
    p_amount,
    p_payment_id,
    p_paid_at,
    p_payment_method,
    p_account_id,
    null
  );

  select * into v_voucher
  from public.payment_vouchers
  where payment_id = p_payment_id
    and user_id = auth.uid();

  if not found then
    perform public.create_payment_voucher(
      p_voucher_id,
      p_customer_id,
      null,
      p_payment_id,
      p_amount,
      'receipt',
      p_payment_method,
      p_account_id,
      coalesce(nullif(trim(p_description), ''), 'تحصيل دفعة فاتورة'),
      coalesce((p_paid_at at time zone 'Africa/Cairo')::date, current_date)
    );

    select * into v_voucher
    from public.payment_vouchers
    where id = p_voucher_id and user_id = auth.uid();
  end if;

  return jsonb_build_object(
    'payment_id', (v_payment->>'payment_id')::uuid,
    'invoice_id', p_invoice_id,
    'paid', v_payment->'paid',
    'voucher_id', v_voucher.id,
    'voucher_number', v_voucher.voucher_number
  );
end;
$$;

revoke all on function public.record_invoice_payment_with_voucher(uuid, uuid, numeric, timestamptz, text, text, text, uuid, uuid) from public, anon;
grant execute on function public.record_invoice_payment_with_voucher(uuid, uuid, numeric, timestamptz, text, text, text, uuid, uuid) to authenticated;

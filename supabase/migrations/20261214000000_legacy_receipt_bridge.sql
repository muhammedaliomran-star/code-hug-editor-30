-- Allow a receipt to settle an old customer balance without creating a fake invoice.

create or replace function public.sync_customer_opening_balance_after_legacy_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer_id uuid;
begin
  select customer_id
  into v_customer_id
  from public.customer_legacy_installments
  where id = new.installment_id;

  if v_customer_id is not null then
    update public.customers
    set opening_balance = greatest(opening_balance - new.amount, 0)
    where id = v_customer_id
      and user_id = new.user_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_sync_customer_opening_balance_after_legacy_payment
  on public.customer_legacy_installment_payments;

create trigger trg_sync_customer_opening_balance_after_legacy_payment
after insert on public.customer_legacy_installment_payments
for each row
execute function public.sync_customer_opening_balance_after_legacy_payment();

create or replace function public.record_legacy_installment_payment_with_voucher(
  p_installment_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_paid_date date default current_date,
  p_payment_method text default 'cash',
  p_account_id text default null,
  p_description text default null,
  p_voucher_id uuid default gen_random_uuid()
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_installment public.customer_legacy_installments;
  v_payment jsonb;
  v_voucher public.payment_vouchers;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_installment
  from public.customer_legacy_installments
  where id = p_installment_id
    and customer_id = p_customer_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'قسط الحساب القديم غير موجود أو لا يخص العميل المحدد';
  end if;

  v_payment := public.record_customer_legacy_installment_payment(
    p_installment_id,
    p_amount,
    p_paid_date,
    p_description
  );

  perform public.create_payment_voucher(
    p_voucher_id,
    p_customer_id,
    null,
    null,
    round(p_amount * 100),
    'receipt',
    p_payment_method,
    p_account_id,
    coalesce(nullif(trim(p_description), ''), 'سداد من الحساب القديم'),
    coalesce(p_paid_date, current_date)
  );

  select * into v_voucher
  from public.payment_vouchers
  where id = p_voucher_id
    and user_id = auth.uid();

  return jsonb_build_object(
    'legacy_payment_id', v_payment->>'id',
    'installment_id', p_installment_id,
    'voucher_id', v_voucher.id,
    'voucher_number', v_voucher.voucher_number,
    'remaining_cents', v_payment->'remaining_cents'
  );
end;
$$;

revoke all on function public.sync_customer_opening_balance_after_legacy_payment() from public, anon, authenticated;
revoke all on function public.record_legacy_installment_payment_with_voucher(uuid, uuid, numeric, date, text, text, text, uuid) from public, anon;
grant execute on function public.record_legacy_installment_payment_with_voucher(uuid, uuid, numeric, date, text, text, text, uuid) to authenticated;

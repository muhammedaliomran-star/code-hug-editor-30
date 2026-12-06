-- Final payment-voucher guards:
-- 1) void is idempotent for safe offline retries;
-- 2) receipt vouchers linked to invoice payments cannot drift away from
--    the payment and its treasury movement.

create or replace function public.update_payment_voucher(
  p_voucher_id uuid,
  p_customer_id uuid,
  p_supplier_id uuid,
  p_amount numeric,
  p_type text,
  p_payment_method text,
  p_account_id text,
  p_description text,
  p_voucher_date date
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.payment_vouchers;
  v_row public.payment_vouchers;
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_existing
  from public.payment_vouchers
  where id = p_voucher_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'السند غير موجود أو غير مسموح';
  end if;

  if v_existing.status <> 'active' then
    raise exception 'لا يمكن تعديل سند ملغى';
  end if;

  if v_existing.payment_id is not null then
    raise exception 'لا يمكن تعديل سند مرتبط بدفعة فاتورة؛ عدّل الدفعة الأصلية من شاشة الفاتورة';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'مبلغ السند يجب أن يكون أكبر من صفر';
  end if;
  if p_type not in ('receipt', 'payment') then
    raise exception 'نوع السند غير صحيح';
  end if;
  if p_customer_id is null and p_supplier_id is null then
    raise exception 'يجب اختيار جهة السند';
  end if;
  if p_customer_id is not null and p_supplier_id is not null then
    raise exception 'لا يمكن ربط السند بعميل ومورد معًا';
  end if;

  if v_account <> 'acc-cash-main' and not exists (
    select 1
    from public.treasury_accounts a
    where a.user_id = auth.uid()
      and a.active
      and (a.local_key = v_account or a.id::text = v_account)
  ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  update public.payment_vouchers
  set
    customer_id = p_customer_id,
    supplier_id = p_supplier_id,
    amount = p_amount,
    type = p_type,
    payment_method = public.normalize_payment_method(p_payment_method),
    account_id = v_account,
    description = nullif(trim(p_description), ''),
    voucher_date = coalesce(p_voucher_date, voucher_date)
  where id = p_voucher_id
    and user_id = auth.uid()
    and status = 'active'
  returning * into v_row;

  if not found then
    raise exception 'السند غير موجود أو ملغى';
  end if;

  perform public.sync_payment_voucher_treasury(
    v_row.id,
    auth.uid(),
    v_row.type,
    v_row.amount,
    v_row.account_id,
    v_row.voucher_date,
    v_row.description,
    false
  );

  return jsonb_build_object(
    'id', v_row.id,
    'voucher_number', v_row.voucher_number,
    'status', v_row.status
  );
end;
$$;

create or replace function public.void_payment_voucher(
  p_voucher_id uuid,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.payment_vouchers;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_row
  from public.payment_vouchers
  where id = p_voucher_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'السند غير موجود أو غير مسموح';
  end if;

  -- A retry after a successful commit is a successful no-op.
  if v_row.status = 'voided' then
    return jsonb_build_object(
      'id', v_row.id,
      'voucher_number', v_row.voucher_number,
      'status', v_row.status,
      'idempotent_replay', true
    );
  end if;

  update public.payment_vouchers
  set
    status = 'voided',
    voided_at = coalesce(voided_at, now()),
    void_reason = coalesce(void_reason, nullif(trim(p_reason), ''))
  where id = p_voucher_id
    and user_id = auth.uid()
    and status = 'active'
  returning * into v_row;

  if v_row.payment_id is null then
    perform public.sync_payment_voucher_treasury(
      v_row.id,
      auth.uid(),
      v_row.type,
      v_row.amount,
      v_row.account_id,
      v_row.voucher_date,
      v_row.description,
      true
    );
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'voucher_number', v_row.voucher_number,
    'status', v_row.status,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.update_payment_voucher(
  uuid, uuid, uuid, numeric, text, text, text, text, date
) from public, anon;
grant execute on function public.update_payment_voucher(
  uuid, uuid, uuid, numeric, text, text, text, text, date
) to authenticated;

revoke all on function public.void_payment_voucher(uuid, text)
from public, anon;
grant execute on function public.void_payment_voucher(uuid, text)
to authenticated;

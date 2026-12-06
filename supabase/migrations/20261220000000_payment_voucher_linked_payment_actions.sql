-- Explicit actions for linked payment vouchers.
-- A normal voucher void remains voucher-only; this RPC voids the linked invoice payment too.

create or replace function public.void_payment_voucher_with_payment(
  p_voucher_id uuid,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.payment_vouchers;
  v_payment public.payments;
  v_result jsonb;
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

  if v_row.payment_id is null then
    raise exception 'هذا سند مستقل ولا يرتبط بدفعة فاتورة';
  end if;

  if v_row.status = 'voided' then
    return jsonb_build_object(
      'voucher_id', v_row.id,
      'payment_id', v_row.payment_id,
      'status', v_row.status,
      'idempotent_replay', true
    );
  end if;

  select * into v_payment
  from public.payments
  where id = v_row.payment_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'الدفعة المرتبطة غير موجودة أو غير تابعة للمستخدم الحالي';
  end if;

  v_result := public.void_invoice_payment(
    v_payment.id,
    coalesce(nullif(trim(p_reason), ''), 'إلغاء سند ودفعة الفاتورة المرتبطة')
  );

  update public.payment_vouchers
  set
    status = 'voided',
    voided_at = coalesce(voided_at, now()),
    void_reason = coalesce(void_reason, nullif(trim(p_reason), ''))
  where id = v_row.id
    and user_id = auth.uid()
    and status = 'active'
  returning * into v_row;

  return jsonb_build_object(
    'voucher_id', v_row.id,
    'voucher_number', v_row.voucher_number,
    'payment_id', v_payment.id,
    'invoice_id', v_payment.invoice_id,
    'status', v_row.status,
    'payment_result', v_result
  );
end;
$$;

create or replace function public.restore_payment_voucher(
  p_voucher_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.payment_vouchers;
  v_payment public.payments;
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

  if v_row.status = 'active' then
    return jsonb_build_object(
      'id', v_row.id,
      'voucher_number', v_row.voucher_number,
      'status', v_row.status,
      'idempotent_replay', true
    );
  end if;

  if v_row.payment_id is not null then
    select * into v_payment
    from public.payments
    where id = v_row.payment_id
      and user_id = auth.uid()
    for update;

    if not found or coalesce(v_payment.voided, false) then
      raise exception 'لا يمكن استعادة السند لأن الدفعة المرتبطة ملغاة أو غير موجودة';
    end if;
  end if;

  update public.payment_vouchers
  set
    status = 'active',
    voided_at = null,
    void_reason = null
  where id = v_row.id
    and user_id = auth.uid()
    and status = 'voided'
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
      false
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

revoke all on function public.void_payment_voucher_with_payment(uuid, text) from public, anon;
grant execute on function public.void_payment_voucher_with_payment(uuid, text) to authenticated;
revoke all on function public.restore_payment_voucher(uuid) from public, anon;
grant execute on function public.restore_payment_voucher(uuid) to authenticated;

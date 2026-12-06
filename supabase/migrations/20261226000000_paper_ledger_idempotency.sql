-- Idempotent paper-ledger writes.
-- A retry with the same operation_id returns the original row instead of inserting twice.

alter table public.customer_legacy_paper_payments
  add column if not exists operation_id uuid;

create unique index if not exists customer_legacy_paper_payments_operation_uidx
on public.customer_legacy_paper_payments(user_id, operation_id)
where operation_id is not null;

drop function if exists public.record_customer_legacy_paper_payment(uuid, date, numeric, text);

create or replace function public.record_customer_legacy_paper_payment(
  p_customer_id uuid,
  p_paid_date date,
  p_amount numeric,
  p_notes text default null,
  p_operation_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.customers;
  v_amount bigint;
  v_notes text := nullif(trim(p_notes), '');
  v_row public.customer_legacy_paper_payments;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if p_paid_date is null then
    raise exception 'تاريخ السداد مطلوب';
  end if;

  v_amount := round(coalesce(p_amount, 0) * 100)::bigint;
  if v_amount <= 0 then
    raise exception 'مبلغ السداد يجب أن يكون أكبر من صفر';
  end if;

  select * into v_customer
  from public.customers
  where id = p_customer_id
    and user_id = auth.uid();

  if not found then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if p_operation_id is not null then
    select * into v_row
    from public.customer_legacy_paper_payments
    where user_id = auth.uid()
      and operation_id = p_operation_id
    for update;

    if found then
      if v_row.customer_id <> p_customer_id
         or v_row.paid_date <> p_paid_date
         or v_row.amount <> v_amount
         or v_row.notes is distinct from v_notes then
        raise exception 'معرّف العملية مستخدم ببيانات سداد مختلفة';
      end if;

      return jsonb_build_object(
        'id', v_row.id,
        'paper_month', v_row.paper_month,
        'paid_date', v_row.paid_date,
        'amount_cents', v_row.amount,
        'notes', v_row.notes,
        'operation_id', v_row.operation_id,
        'idempotent_replay', true
      );
    end if;
  end if;

  insert into public.customer_legacy_paper_payments (
    user_id,
    customer_id,
    paper_month,
    paid_date,
    amount,
    notes,
    operation_id
  ) values (
    auth.uid(),
    p_customer_id,
    date_trunc('month', p_paid_date)::date,
    p_paid_date,
    v_amount,
    v_notes,
    p_operation_id
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'paper_month', v_row.paper_month,
    'paid_date', v_row.paid_date,
    'amount_cents', v_row.amount,
    'notes', v_row.notes,
    'operation_id', v_row.operation_id,
    'idempotent_replay', false
  );
exception
  when unique_violation then
    if p_operation_id is not null then
      select * into v_row
      from public.customer_legacy_paper_payments
      where user_id = auth.uid()
        and operation_id = p_operation_id;

      if found then
        return jsonb_build_object(
          'id', v_row.id,
          'paper_month', v_row.paper_month,
          'paid_date', v_row.paid_date,
          'amount_cents', v_row.amount,
          'notes', v_row.notes,
          'operation_id', v_row.operation_id,
          'idempotent_replay', true
        );
      end if;
    end if;
    raise;
end;
$$;

revoke all on function public.record_customer_legacy_paper_payment(uuid, date, numeric, text, uuid) from public, anon;
grant execute on function public.record_customer_legacy_paper_payment(uuid, date, numeric, text, uuid) to authenticated;

-- Dedicated paper-ledger reads and reversible voids.

alter table public.customer_legacy_paper_payments
  add column if not exists operation_id uuid;

create or replace function public.get_customer_paper_ledger(
  p_customer_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_customer public.customers;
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

  return jsonb_build_object(
    'customer', to_jsonb(v_customer),
    'legacy_installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', li.id,
        'installment_number', li.installment_number,
        'due_date', li.due_date,
        'amount_cents', li.amount,
        'paid_amount_cents', coalesce(lp.paid_total, 0),
        'remaining_cents', greatest(li.amount - coalesce(lp.paid_total, 0), 0),
        'status', case
          when coalesce(lp.paid_total, 0) >= li.amount then 'paid'
          when coalesce(lp.paid_total, 0) > 0 then 'partial'
          when li.due_date < current_date then 'overdue'
          else 'upcoming'
        end
      ) order by li.installment_number)
      from public.customer_legacy_installments li
      left join lateral (
        select coalesce(sum(p.amount), 0) as paid_total
        from public.customer_legacy_installment_payments p
        where p.installment_id = li.id
          and p.user_id = auth.uid()
          and p.voided_at is null
      ) lp on true
      where li.customer_id = v_customer.id and li.user_id = auth.uid()
    ), '[]'::jsonb),
    'paper_payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', pp.id,
        'paper_month', pp.paper_month,
        'paid_date', pp.paid_date,
        'amount_cents', pp.amount,
        'notes', pp.notes,
        'operation_id', pp.operation_id,
        'voided', pp.voided_at is not null,
        'voided_at', pp.voided_at,
        'void_reason', pp.void_reason
      ) order by pp.paper_month desc, pp.paid_date desc, pp.created_at desc)
      from public.customer_legacy_paper_payments pp
      where pp.customer_id = v_customer.id and pp.user_id = auth.uid()
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.void_customer_legacy_paper_payment(
  p_payment_id uuid,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.customer_legacy_paper_payments;
  v_replay boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_row
  from public.customer_legacy_paper_payments
  where id = p_payment_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'سداد الدفتر الورقي غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if v_row.voided_at is not null then
    v_replay := true;
  else
    update public.customer_legacy_paper_payments
    set voided_at = now(), void_reason = nullif(trim(p_reason), '')
    where id = p_payment_id and user_id = auth.uid();

    select * into v_row
    from public.customer_legacy_paper_payments
    where id = p_payment_id and user_id = auth.uid();
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'customer_id', v_row.customer_id,
    'paper_month', v_row.paper_month,
    'paid_date', v_row.paid_date,
    'amount_cents', v_row.amount,
    'notes', v_row.notes,
    'voided', true,
    'voided_at', v_row.voided_at,
    'void_reason', v_row.void_reason,
    'idempotent_replay', v_replay
  );
end;
$$;

revoke all on function public.get_customer_paper_ledger(uuid) from public, anon;
grant execute on function public.get_customer_paper_ledger(uuid) to authenticated;

revoke all on function public.void_customer_legacy_paper_payment(uuid, text) from public, anon;
grant execute on function public.void_customer_legacy_paper_payment(uuid, text) to authenticated;

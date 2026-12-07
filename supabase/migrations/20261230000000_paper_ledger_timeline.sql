-- Separate product acquisition dates from paper payment dates.

alter table public.customer_legacy_paper_payment_items
  add column if not exists acquired_date date;

update public.customer_legacy_paper_payment_items pi
set acquired_date = pp.paid_date
from public.customer_legacy_paper_payments pp
where pp.id = pi.payment_id
  and pi.acquired_date is null;

alter table public.customer_legacy_paper_payment_items
  alter column acquired_date set default current_date;

alter table public.customer_legacy_paper_payment_items
  alter column acquired_date set not null;

create or replace function public.record_customer_legacy_paper_payment_with_products(
  p_customer_id uuid,
  p_paid_date date,
  p_amount numeric,
  p_notes text default null,
  p_operation_id uuid default null,
  p_items jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_parent jsonb;
  v_payment_id uuid;
  v_item jsonb;
  v_name text;
  v_acquired_date date;
  v_quantity numeric;
  v_purchase_unit bigint;
  v_sale_unit bigint;
  v_purchase_total bigint;
  v_sale_total bigint;
  v_profit bigint;
begin
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception 'بيانات المنتجات غير صحيحة';
  end if;

  v_parent := public.record_customer_legacy_paper_payment(
    p_customer_id,
    p_paid_date,
    p_amount,
    p_notes,
    p_operation_id,
    '[]'::jsonb
  );

  v_payment_id := (v_parent->>'id')::uuid;

  if coalesce((v_parent->>'idempotent_replay')::boolean, false) then
    return v_parent || jsonb_build_object(
      'items_count', (
        select count(*)
        from public.customer_legacy_paper_payment_items
        where payment_id = v_payment_id
      )
    );
  end if;

  for v_item in
    select value
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_name := nullif(trim(v_item->>'product_name'), '');
    v_acquired_date := coalesce(
      nullif(v_item->>'acquired_date', '')::date,
      p_paid_date
    );
    v_quantity := coalesce(nullif(v_item->>'quantity', '')::numeric, 0);
    v_purchase_unit := round(
      coalesce(nullif(v_item->>'purchase_unit_amount', '')::numeric, 0) * 100
    )::bigint;
    v_sale_unit := round(
      coalesce(nullif(v_item->>'sale_unit_amount', '')::numeric, 0) * 100
    )::bigint;

    if v_name is null
       or v_acquired_date is null
       or v_quantity <= 0
       or v_purchase_unit < 0
       or v_sale_unit < 0 then
      raise exception 'بيانات المنتج غير مكتملة أو غير صحيحة';
    end if;

    v_purchase_total := round(v_quantity * v_purchase_unit)::bigint;
    v_sale_total := round(v_quantity * v_sale_unit)::bigint;
    v_profit := v_sale_total - v_purchase_total;

    insert into public.customer_legacy_paper_payment_items (
      user_id,
      payment_id,
      product_name,
      acquired_date,
      quantity,
      purchase_unit_amount,
      sale_unit_amount,
      purchase_total,
      sale_total,
      profit_amount,
      profit_percentage
    ) values (
      auth.uid(),
      v_payment_id,
      v_name,
      v_acquired_date,
      v_quantity,
      v_purchase_unit,
      v_sale_unit,
      v_purchase_total,
      v_sale_total,
      v_profit,
      case
        when v_sale_total > 0
        then round((v_profit::numeric / v_sale_total) * 100, 2)
        else 0
      end
    );
  end loop;

  return v_parent || jsonb_build_object(
    'items_count', (
      select count(*)
      from public.customer_legacy_paper_payment_items
      where payment_id = v_payment_id
    )
  );
end;
$$;

revoke all on function public.record_customer_legacy_paper_payment_with_products(uuid, date, numeric, text, uuid, jsonb) from public, anon;
grant execute on function public.record_customer_legacy_paper_payment_with_products(uuid, date, numeric, text, uuid, jsonb) to authenticated;

create or replace function public.get_customer_paper_ledger_timeline(
  p_customer_id uuid
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_customer_exists boolean;
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select exists(
    select 1
    from public.customers
    where id = p_customer_id and user_id = auth.uid()
  ) into v_customer_exists;

  if not v_customer_exists then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  select coalesce(jsonb_agg(to_jsonb(event_row) order by event_row.event_date desc, event_row.sort_order, event_row.created_at desc), '[]'::jsonb)
  into v_result
  from (
    select
      pp.id,
      'payment'::text as event_type,
      pp.paid_date as event_date,
      2 as sort_order,
      pp.created_at,
      pp.amount as amount_cents,
      pp.notes,
      pp.voided_at is not null as voided,
      pp.voided_at,
      pp.void_reason,
      null::text as product_name,
      null::numeric as quantity,
      null::bigint as purchase_total_cents,
      null::bigint as sale_total_cents,
      null::bigint as profit_amount_cents,
      null::numeric as profit_percentage,
      pp.id as payment_id
    from public.customer_legacy_paper_payments pp
    where pp.customer_id = p_customer_id
      and pp.user_id = auth.uid()

    union all

    select
      pi.id,
      'product'::text as event_type,
      pi.acquired_date as event_date,
      1 as sort_order,
      pi.created_at,
      null::bigint as amount_cents,
      null::text as notes,
      pp.voided_at is not null as voided,
      pp.voided_at,
      pp.void_reason,
      pi.product_name,
      pi.quantity,
      pi.purchase_total as purchase_total_cents,
      pi.sale_total as sale_total_cents,
      pi.profit_amount as profit_amount_cents,
      pi.profit_percentage,
      pi.payment_id
    from public.customer_legacy_paper_payment_items pi
    join public.customer_legacy_paper_payments pp on pp.id = pi.payment_id
    where pp.customer_id = p_customer_id
      and pp.user_id = auth.uid()
      and pi.user_id = auth.uid()
  ) event_row;

  return v_result;
end;
$$;

revoke all on function public.get_customer_paper_ledger_timeline(uuid) from public, anon;
grant execute on function public.get_customer_paper_ledger_timeline(uuid) to authenticated;

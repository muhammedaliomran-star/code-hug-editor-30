-- Allow independent paper-ledger product and payment entries.

alter table public.customer_legacy_paper_payments
  drop constraint if exists customer_legacy_paper_payments_amount_check;

alter table public.customer_legacy_paper_payments
  add constraint customer_legacy_paper_payments_amount_nonnegative_check
  check (amount >= 0);

create or replace function public.record_customer_legacy_paper_payment_with_products_v3(
  p_customer_id uuid,
  p_paid_date date,
  p_amount numeric default 0,
  p_notes text default null,
  p_operation_id uuid default null,
  p_items jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.customers;
  v_row public.customer_legacy_paper_payments;
  v_amount bigint;
  v_notes text := nullif(trim(p_notes), '');
  v_item jsonb;
  v_name text;
  v_acquired_date date;
  v_quantity numeric;
  v_purchase_unit bigint;
  v_sale_unit bigint;
  v_purchase_total bigint;
  v_sale_total bigint;
  v_profit bigint;
  v_item_count integer;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if p_paid_date is null then
    raise exception 'تاريخ السداد أو التسجيل مطلوب';
  end if;

  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception 'بيانات المنتجات غير صحيحة';
  end if;

  v_item_count := jsonb_array_length(coalesce(p_items, '[]'::jsonb));
  v_amount := round(coalesce(p_amount, 0) * 100)::bigint;

  if v_amount < 0 then
    raise exception 'مبلغ السداد لا يمكن أن يكون سالبًا';
  end if;

  if v_amount = 0 and v_item_count = 0 then
    raise exception 'أدخل مبلغ سداد أو أضف منتجًا واحدًا على الأقل';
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
        raise exception 'معرّف العملية مستخدم ببيانات مختلفة';
      end if;

      return jsonb_build_object(
        'id', v_row.id,
        'paper_month', v_row.paper_month,
        'paid_date', v_row.paid_date,
        'amount_cents', v_row.amount,
        'notes', v_row.notes,
        'operation_id', v_row.operation_id,
        'items_count', (
          select count(*)
          from public.customer_legacy_paper_payment_items
          where payment_id = v_row.id
        ),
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
  ) returning * into v_row;

  for v_item in
    select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb))
  loop
    v_name := nullif(trim(v_item->>'product_name'), '');
    v_acquired_date := coalesce(nullif(v_item->>'acquired_date', '')::date, p_paid_date);
    v_quantity := coalesce(nullif(v_item->>'quantity', '')::numeric, 0);
    v_purchase_unit := round(coalesce(nullif(v_item->>'purchase_unit_amount', '')::numeric, 0) * 100)::bigint;
    v_sale_unit := round(coalesce(nullif(v_item->>'sale_unit_amount', '')::numeric, 0) * 100)::bigint;

    if v_name is null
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
      v_row.id,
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

  return jsonb_build_object(
    'id', v_row.id,
    'paper_month', v_row.paper_month,
    'paid_date', v_row.paid_date,
    'amount_cents', v_row.amount,
    'notes', v_row.notes,
    'operation_id', v_row.operation_id,
    'items_count', v_item_count,
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.record_customer_legacy_paper_payment_with_products_v3(uuid, date, numeric, text, uuid, jsonb) from public, anon;
grant execute on function public.record_customer_legacy_paper_payment_with_products_v3(uuid, date, numeric, text, uuid, jsonb) to authenticated;

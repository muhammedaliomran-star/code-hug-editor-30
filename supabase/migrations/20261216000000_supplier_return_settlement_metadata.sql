-- Persist supplier-return settlement details and align treasury behavior with the UI.
alter table public.return_records
  add column if not exists payment_method text not null default 'none',
  add column if not exists account_id text,
  add column if not exists reference_number text,
  add column if not exists settlement_notes text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'return_records_payment_method_check'
      and conrelid = 'public.return_records'::regclass
  ) then
    alter table public.return_records
      add constraint return_records_payment_method_check
      check (payment_method in ('cash', 'bank', 'transfer', 'supplier_credit', 'none'));
  end if;
end;
$$;

create index if not exists return_records_user_settlement_idx
  on public.return_records(user_id, payment_method, created_at desc);

drop function if exists public.create_supplier_return(uuid, text, jsonb, uuid, text);

create or replace function public.create_supplier_return(
  p_purchase_id uuid,
  p_reason text,
  p_items jsonb,
  p_return_id uuid default null,
  p_payment_method text default 'none',
  p_account_id text default null,
  p_reference_number text default null,
  p_settlement_notes text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase public.purchases;
  v_existing public.return_records;
  v_return_id uuid := coalesce(p_return_id, gen_random_uuid());
  v_item jsonb;
  v_stock public.stock_items;
  v_name text;
  v_qty integer;
  v_cost numeric;
  v_bought integer;
  v_returned integer;
  v_total numeric := 0;
  v_method text := coalesce(nullif(trim(p_payment_method), ''), 'none');
  v_account text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if v_method not in ('cash', 'bank', 'transfer', 'supplier_credit', 'none') then
    raise exception 'طريقة تسوية مرتجع المورد غير مدعومة';
  end if;

  if p_return_id is not null then
    select * into v_existing
    from public.return_records
    where id = p_return_id and user_id = auth.uid() and type = 'supplier'
    for update;

    if found then
      return v_existing.id;
    end if;
  end if;

  select * into v_purchase
  from public.purchases
  where id = p_purchase_id
    and user_id = auth.uid()
    and not deleted
  for update;

  if not found then
    raise exception 'فاتورة الشراء غير موجودة أو محذوفة';
  end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'سبب المرتجع مطلوب';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'اختر صنفًا واحدًا على الأقل';
  end if;

  if v_method in ('cash', 'bank', 'transfer') then
    v_account := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
    if v_account <> 'acc-cash-main' and not exists (
      select 1
      from public.treasury_accounts a
      where a.user_id = auth.uid()
        and a.active
        and (a.local_key = v_account or a.id::text = v_account)
    ) then
      raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
    end if;
  else
    v_account := null;
  end if;

  insert into public.return_records(
    id, user_id, purchase_id, type, total_amount, reason, status, updated_at,
    payment_method, account_id, reference_number, settlement_notes
  ) values (
    v_return_id, auth.uid(), p_purchase_id, 'supplier', 0,
    trim(p_reason), 'active', now(), v_method, v_account,
    nullif(trim(p_reference_number), ''), nullif(trim(p_settlement_notes), '')
  );

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_name := trim(v_item->>'name');
    v_qty := (v_item->>'quantity')::integer;
    v_cost := (v_item->>'unit_cost')::numeric;

    if v_name = '' or v_qty is null or v_qty <= 0 or v_cost is null or v_cost < 0 then
      raise exception 'بيانات المرتجع غير صحيحة';
    end if;

    select coalesce(sum(quantity), 0) into v_bought
    from public.purchase_items
    where purchase_id = p_purchase_id and name = v_name;

    select coalesce(sum(ri.quantity), 0) into v_returned
    from public.return_items ri
    join public.return_records rr on rr.id = ri.return_id
    where rr.purchase_id = p_purchase_id
      and rr.type = 'supplier'
      and rr.status = 'active'
      and ri.name = v_name;

    if v_qty > v_bought - v_returned then
      raise exception 'الكمية المرتجعة أكبر من الكمية المشتراة: %', v_name;
    end if;

    select * into v_stock
    from public.stock_items
    where user_id = auth.uid() and name = v_name
    for update;

    if not found or v_stock.quantity < v_qty then
      raise exception 'المخزون لا يسمح بالمرتجع: %', v_name;
    end if;

    insert into public.return_items(user_id, return_id, name, unit_price, quantity)
    values (auth.uid(), v_return_id, v_name, round(v_cost, 2), v_qty);

    update public.stock_items
    set quantity = quantity - v_qty, updated_at = now()
    where id = v_stock.id and user_id = auth.uid();

    insert into public.stock_movements(
      user_id, stock_item_id, movement_type, quantity, unit_cost, reference_id, notes
    ) values (
      auth.uid(), v_stock.id, 'return', -v_qty, round(v_cost, 2), v_return_id,
      'مرتجع إلى المورد'
    );

    perform public.recalculate_stock_average_cost(v_stock.id);
    v_total := v_total + round(v_cost, 2) * v_qty;
  end loop;

  update public.return_records
  set total_amount = round(v_total, 2), updated_at = now()
  where id = v_return_id and user_id = auth.uid();

  update public.purchases
  set total = greatest(0, total - round(v_total, 2)),
      subtotal = greatest(0, coalesce(subtotal, total) - round(v_total, 2)),
      paid_amount = least(coalesce(paid_amount, 0), greatest(0, total - round(v_total, 2))),
      updated_at = now()
  where id = p_purchase_id and user_id = auth.uid();

  if v_method in ('cash', 'bank', 'transfer') and v_total > 0 then
    insert into public.treasury_transactions(
      id, user_id, to_account_id, type, amount, category, description,
      reference_number, created_at
    ) values (
      v_return_id, auth.uid(), v_account, 'manual_in', round(v_total / 100.0, 2),
      'مرتجع مشتريات', 'رد قيمة مرتجع شراء',
      'purchase-return:' || v_return_id::text, now()
    ) on conflict (id) do update set
      to_account_id = excluded.to_account_id,
      amount = excluded.amount,
      description = excluded.description,
      reference_number = excluded.reference_number;
  end if;

  perform public.assert_purchase_totals(p_purchase_id);
  return v_return_id;
end;
$$;

revoke all on function public.create_supplier_return(uuid, text, jsonb, uuid, text, text, text, text) from public, anon;
grant execute on function public.create_supplier_return(uuid, text, jsonb, uuid, text, text, text, text) to authenticated;

-- Harden supplier returns: idempotent creation, atomic void/reversal,
-- treasury-account ownership, and RPC-only writes.

alter table public.return_records
  add column if not exists status text not null default 'active',
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text,
  add column if not exists updated_at timestamptz not null default now();

update public.return_records
set status = 'active'
where status is null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'return_records_status_check'
      and conrelid = 'public.return_records'::regclass
  ) then
    alter table public.return_records
      add constraint return_records_status_check
      check (status in ('active', 'voided'));
  end if;
end;
$$;

create index if not exists return_records_user_status_created_idx
  on public.return_records(user_id, status, created_at desc);

create or replace function public.search_return_ids(p_search text)
returns table(id uuid)
language sql
security invoker
set search_path = public
as $$
  select rr.id
  from public.return_records rr
  where rr.user_id = auth.uid()
    and (
      rr.id::text ilike '%' || trim(p_search) || '%'
      or coalesce(rr.invoice_id::text, '') ilike '%' || trim(p_search) || '%'
      or coalesce(rr.purchase_id::text, '') ilike '%' || trim(p_search) || '%'
      or coalesce(rr.reason, '') ilike '%' || trim(p_search) || '%'
    );
$$;

revoke all on function public.search_return_ids(text) from public, anon;
grant execute on function public.search_return_ids(text) to authenticated;

-- Voided supplier returns no longer reduce the effective purchase totals.
create or replace function public.assert_purchase_totals(p_purchase_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase public.purchases;
  v_items_total numeric;
  v_return_total numeric;
begin
  select * into v_purchase
  from public.purchases
  where id = p_purchase_id;
  if not found then return; end if;

  select coalesce(sum(unit_cost * quantity), 0)
  into v_items_total
  from public.purchase_items
  where purchase_id = p_purchase_id;

  select coalesce(sum(total_amount), 0)
  into v_return_total
  from public.return_records
  where purchase_id = p_purchase_id
    and type = 'supplier'
    and status = 'active';

  v_items_total := greatest(0, v_items_total - v_return_total);
  if abs(coalesce(v_purchase.subtotal, v_items_total) - v_items_total) > 0.005 then
    raise exception 'إجمالي الأصناف لا يطابق subtotal الفاتورة';
  end if;
  if abs(v_purchase.total - (
    coalesce(v_purchase.subtotal, v_items_total)
    - coalesce(v_purchase.discount_amount, 0)
    + coalesce(v_purchase.tax_amount, 0)
    + coalesce(v_purchase.shipping_amount, 0)
  )) > 0.005 then
    raise exception 'إجمالي الفاتورة لا يطابق الخصم والضريبة والشحن';
  end if;
  if v_purchase.paid_amount < 0 or v_purchase.paid_amount > v_purchase.total then
    raise exception 'قيمة المدفوع غير صحيحة';
  end if;
end;
$$;

drop function if exists public.create_supplier_return(uuid, text, jsonb);

create or replace function public.create_supplier_return(
  p_purchase_id uuid,
  p_reason text,
  p_items jsonb,
  p_return_id uuid default null,
  p_account_id text default null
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
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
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

  if v_account <> 'acc-cash-main' and not exists (
    select 1
    from public.treasury_accounts a
    where a.user_id = auth.uid()
      and a.active
      and (a.local_key = v_account or a.id::text = v_account)
  ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  insert into public.return_records(
    id, user_id, purchase_id, type, total_amount, reason, status, updated_at
  ) values (
    v_return_id, auth.uid(), p_purchase_id, 'supplier', 0,
    trim(p_reason), 'active', now()
  );

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_name := trim(v_item->>'name');
    v_qty := (v_item->>'quantity')::integer;
    v_cost := (v_item->>'unit_cost')::numeric;

    if v_name = '' or v_qty is null or v_qty <= 0 or v_cost is null or v_cost < 0 then
      raise exception 'بيانات المرتجع غير صحيحة';
    end if;

    select coalesce(sum(quantity), 0)
    into v_bought
    from public.purchase_items
    where purchase_id = p_purchase_id and name = v_name;

    select coalesce(sum(ri.quantity), 0)
    into v_returned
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

  if v_purchase.payment_type = 'cash' and v_total > 0 then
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

create or replace function public.void_supplier_return_with_reversal(
  p_return_id uuid,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_return public.return_records;
  v_purchase public.purchases;
  v_item record;
  v_stock public.stock_items;
  v_refund public.treasury_transactions;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_return
  from public.return_records
  where id = p_return_id
    and user_id = auth.uid()
    and type = 'supplier'
  for update;

  if not found then
    raise exception 'مرتجع المورد غير موجود أو غير مسموح';
  end if;

  if v_return.status = 'voided' then
    return jsonb_build_object(
      'id', v_return.id,
      'status', v_return.status,
      'idempotent_replay', true
    );
  end if;

  select * into v_purchase
  from public.purchases
  where id = v_return.purchase_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'فاتورة الشراء الأصلية غير موجودة';
  end if;

  for v_item in
    select name, quantity
    from public.return_items
    where return_id = p_return_id and user_id = auth.uid()
  loop
    select * into v_stock
    from public.stock_items
    where user_id = auth.uid() and name = v_item.name
    order by id
    limit 1
    for update;

    if not found then
      raise exception 'صنف المخزون غير موجود لعكس المرتجع: %', v_item.name;
    end if;

    update public.stock_items
    set quantity = quantity + v_item.quantity, updated_at = now()
    where id = v_stock.id and user_id = auth.uid();

    insert into public.stock_movements(
      user_id, stock_item_id, movement_type, quantity, unit_cost, reference_id, notes
    ) values (
      auth.uid(), v_stock.id, 'reversal', v_item.quantity, v_stock.last_unit_cost,
      p_return_id, 'عكس إلغاء مرتجع مورد'
    );

    perform public.recalculate_stock_average_cost(v_stock.id);
  end loop;

  select * into v_refund
  from public.treasury_transactions
  where id = p_return_id
    and user_id = auth.uid()
    and reference_number = 'purchase-return:' || p_return_id::text
  for update;

  if found then
    perform public.reverse_treasury_transaction(
      v_refund.id,
      auth.uid(),
      v_refund.reference_number,
      'purchase-return:void:' || p_return_id::text,
      coalesce(nullif(trim(p_reason), ''), 'عكس مرتجع مشتريات')
    );
  end if;

  update public.purchases
  set total = total + coalesce(v_return.total_amount, 0),
      subtotal = coalesce(subtotal, total) + coalesce(v_return.total_amount, 0),
      paid_amount = least(coalesce(paid_amount, 0), total + coalesce(v_return.total_amount, 0)),
      updated_at = now()
  where id = v_purchase.id and user_id = auth.uid();

  update public.return_records
  set status = 'voided',
      voided_at = coalesce(voided_at, now()),
      void_reason = coalesce(void_reason, nullif(trim(p_reason), '')),
      updated_at = now()
  where id = p_return_id and user_id = auth.uid();

  perform public.assert_purchase_totals(v_purchase.id);
  return jsonb_build_object(
    'id', p_return_id,
    'status', 'voided',
    'idempotent_replay', false
  );
end;
$$;

-- Return records and items are read-only to clients. All financial and stock
-- mutations must pass through guarded RPCs.
revoke insert, update, delete on public.return_records from authenticated;
revoke insert, update, delete on public.return_items from authenticated;
grant select on public.return_records to authenticated;
grant select on public.return_items to authenticated;

revoke all on function public.create_supplier_return(uuid, text, jsonb, uuid, text) from public, anon;
grant execute on function public.create_supplier_return(uuid, text, jsonb, uuid, text) to authenticated;
revoke all on function public.void_supplier_return_with_reversal(uuid, text) from public, anon;
grant execute on function public.void_supplier_return_with_reversal(uuid, text) to authenticated;

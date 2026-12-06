-- Harden sales returns: ownership, refund-account validation, idempotent treasury,
-- and auditable voids instead of deleting return history.

alter table public.return_records
  add column if not exists voided_by uuid references auth.users(id) on delete set null;

alter table public.invoice_refunds
  add column if not exists status text not null default 'active',
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'invoice_refunds_status_check'
      and conrelid = 'public.invoice_refunds'::regclass
  ) then
    alter table public.invoice_refunds
      add constraint invoice_refunds_status_check
      check (status in ('active', 'voided'));
  end if;
end;
$$;

create unique index if not exists treasury_invoice_refund_reference_uidx
  on public.treasury_transactions(user_id, reference_number)
  where reference_number like 'invoice-refund:%';

create or replace function public.create_sale_return(
  p_invoice_id uuid,
  p_reason text,
  p_items jsonb,
  p_return_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invoice public.invoices;
  v_customer public.customers;
  v_existing public.return_records;
  v_return_id uuid := coalesce(p_return_id, gen_random_uuid());
  v_item jsonb;
  v_stock public.stock_items;
  v_name text;
  v_qty integer;
  v_price numeric;
  v_sold integer;
  v_returned integer;
  v_total numeric := 0;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if p_return_id is not null then
    select * into v_existing
    from public.return_records
    where id = p_return_id
      and user_id = auth.uid()
    for update;

    if found then
      if v_existing.type <> 'sale'
         or v_existing.invoice_id <> p_invoice_id then
        raise exception 'معرف المرتجع مستخدم لعملية أخرى';
      end if;
      return v_existing.id;
    end if;
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
    and user_id = auth.uid()
    and not coalesce(deleted, false)
  for update;

  if not found then
    raise exception 'الفاتورة غير موجودة أو غير تابعة للمستخدم الحالي';
  end if;

  if v_invoice.status in ('cancelled', 'returned_full') then
    raise exception 'لا يمكن إنشاء مرتجع من فاتورة ملغاة أو مرتجعة بالكامل';
  end if;

  select * into v_customer
  from public.customers
  where id = v_invoice.customer_id
    and user_id = auth.uid();

  if not found then
    raise exception 'عميل الفاتورة غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if nullif(trim(coalesce(p_reason, '')), '') is null then
    raise exception 'سبب المرتجع مطلوب';
  end if;

  if jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) = 0 then
    raise exception 'اختر صنفًا واحدًا على الأقل';
  end if;

  insert into public.return_records(
    id, user_id, invoice_id, type, total_amount, reason, status, created_by, updated_at
  ) values (
    v_return_id, auth.uid(), p_invoice_id, 'sale', 0,
    trim(p_reason), 'active', auth.uid(), now()
  );

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_name := trim(v_item->>'name');
    v_qty := (v_item->>'quantity')::integer;
    v_price := (v_item->>'unit_price')::numeric;

    if v_name = '' or v_qty is null or v_qty <= 0
       or v_price is null or v_price < 0 then
      raise exception 'بيانات المرتجع غير صحيحة';
    end if;

    select coalesce(sum(quantity), 0)
    into v_sold
    from public.invoice_items
    where invoice_id = p_invoice_id
      and name = v_name;

    select coalesce(sum(ri.quantity), 0)
    into v_returned
    from public.return_items ri
    join public.return_records rr on rr.id = ri.return_id
    where rr.invoice_id = p_invoice_id
      and rr.type = 'sale'
      and rr.status = 'active'
      and ri.name = v_name;

    if v_qty > v_sold - v_returned then
      raise exception 'الكمية المرتجعة أكبر من الكمية المباعة: %', v_name;
    end if;

    select * into v_stock
    from public.stock_items
    where user_id = auth.uid()
      and name = v_name
    for update;

    if not found then
      raise exception 'صنف المخزون غير موجود: %', v_name;
    end if;

    insert into public.return_items(user_id, return_id, name, unit_price, quantity)
    values (auth.uid(), v_return_id, v_name, round(v_price, 2), v_qty);

    update public.stock_items
    set quantity = quantity + v_qty,
        updated_at = now()
    where id = v_stock.id
      and user_id = auth.uid();

    insert into public.stock_movements(
      user_id, stock_item_id, movement_type, quantity, unit_cost, reference_id, notes
    ) values (
      auth.uid(), v_stock.id, 'return', v_qty, v_stock.last_unit_cost,
      v_return_id, 'مرتجع بيع'
    );

    v_total := v_total + round(v_price, 2) * v_qty;
  end loop;

  update public.return_records
  set total_amount = round(v_total, 2), updated_at = now()
  where id = v_return_id;

  update public.invoices
  set total = greatest(0, total - round(v_total, 2)),
      paid = least(
        greatest(0, total - round(v_total, 2)),
        down_payment + coalesce((
          select sum(p.amount)
          from public.payments p
          where p.invoice_id = id
            and p.user_id = auth.uid()
            and not coalesce(p.voided, false)
        ), 0)
      ),
      status = case
        when greatest(0, total - round(v_total, 2)) <= 0 then 'returned_full'
        when paid >= greatest(0, total - round(v_total, 2)) then 'paid'
        else 'returned_partial'
      end,
      updated_at = now()
  where id = p_invoice_id
    and user_id = auth.uid();

  return v_return_id;
end;
$$;

create or replace function public.create_sale_return_with_refund(
  p_invoice_id uuid,
  p_reason text,
  p_items jsonb,
  p_payment_method text default 'cash',
  p_account_id text default null,
  p_reference_number text default null,
  p_return_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invoice public.invoices;
  v_existing public.return_records;
  v_return_id uuid;
  v_paid numeric;
  v_new_total numeric;
  v_refund numeric;
  v_method text := coalesce(nullif(trim(p_payment_method), ''), 'cash');
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if v_method not in ('cash', 'bank', 'transfer', 'electronic', 'none') then
    raise exception 'طريقة رد المبلغ غير صحيحة';
  end if;

  if p_return_id is not null then
    select * into v_existing
    from public.return_records
    where id = p_return_id
      and user_id = auth.uid()
    for update;

    if found then
      if v_existing.type <> 'sale'
         or v_existing.invoice_id <> p_invoice_id then
        raise exception 'معرف المرتجع مستخدم لعملية أخرى';
      end if;
      return v_existing.id;
    end if;
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
    and user_id = auth.uid()
    and not coalesce(deleted, false)
  for update;

  if not found then
    raise exception 'الفاتورة غير موجودة أو غير تابعة للمستخدم الحالي';
  end if;

  if v_invoice.status in ('cancelled', 'returned_full') then
    raise exception 'لا يمكن رد فاتورة ملغاة أو مرتجعة بالكامل';
  end if;

  if v_account <> 'acc-cash-main'
     and not exists (
       select 1
       from public.treasury_accounts a
       where a.user_id = auth.uid()
         and a.active
         and (a.id::text = v_account or a.local_key = v_account)
     ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  v_paid := coalesce(v_invoice.paid, 0);
  v_return_id := public.create_sale_return(
    p_invoice_id, p_reason, p_items, p_return_id
  );

  select total into v_new_total
  from public.invoices
  where id = p_invoice_id
    and user_id = auth.uid();

  v_refund := greatest(0, v_paid - v_new_total);

  if v_refund > v_paid then
    raise exception 'قيمة الرد أكبر من إجمالي المدفوع';
  end if;

  if v_refund > 0 then
    insert into public.invoice_refunds(
      user_id, invoice_id, return_id, amount, payment_method,
      account_id, reference_number, status
    ) values (
      auth.uid(), p_invoice_id, v_return_id, v_refund, v_method,
      v_account, nullif(trim(p_reference_number), ''), 'active'
    );

    if v_method = 'cash' then
      insert into public.treasury_transactions(
        id, user_id, from_account_id, type, amount, category,
        description, reference_number, created_at
      ) values (
        gen_random_uuid(), auth.uid(), v_account, 'manual_out', v_refund,
        'مرتجع مبيعات', 'رد مبلغ مرتجع فاتورة',
        'invoice-refund:' || v_return_id::text, now()
      ) on conflict (user_id, reference_number) do nothing;
    end if;
  end if;

  return v_return_id;
end;
$$;

create or replace function public.delete_sale_return_with_reversal(
  p_return_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_return public.return_records;
  v_invoice public.invoices;
  v_refund public.invoice_refunds;
  v_tx public.treasury_transactions;
  v_item record;
  v_stock public.stock_items;
  v_remaining numeric;
  v_new_total numeric;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_return
  from public.return_records
  where id = p_return_id
    and user_id = auth.uid()
    and type = 'sale'
  for update;

  if not found then
    raise exception 'مرتجع البيع غير موجود أو غير مسموح';
  end if;

  if v_return.status = 'voided' then
    return;
  end if;

  select * into v_invoice
  from public.invoices
  where id = v_return.invoice_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'الفاتورة الأصلية غير موجودة';
  end if;

  for v_item in
    select name, quantity
    from public.return_items
    where return_id = p_return_id
      and user_id = auth.uid()
  loop
    select * into v_stock
    from public.stock_items
    where user_id = auth.uid()
      and name = v_item.name
    order by id
    limit 1
    for update;

    if not found or v_stock.quantity < v_item.quantity then
      raise exception 'لا يمكن عكس المرتجع لأن المخزون الحالي غير كافٍ: %', v_item.name;
    end if;

    update public.stock_items
    set quantity = quantity - v_item.quantity,
        updated_at = now()
    where id = v_stock.id;

    insert into public.stock_movements(
      user_id, stock_item_id, movement_type, quantity,
      unit_cost, reference_id, notes
    ) values (
      auth.uid(), v_stock.id, 'reversal', -v_item.quantity,
      v_stock.last_unit_cost, p_return_id, 'عكس مرتجع بيع'
    );
  end loop;

  select * into v_refund
  from public.invoice_refunds
  where return_id = p_return_id
    and user_id = auth.uid()
    and status = 'active'
  for update;

  if found then
    if v_refund.payment_method = 'cash' then
      select * into v_tx
      from public.treasury_transactions
      where user_id = auth.uid()
        and reference_number = 'invoice-refund:' || p_return_id::text
      for update;

      if found then
        perform public.reverse_treasury_transaction(
          v_tx.id,
          auth.uid(),
          v_tx.reference_number,
          'invoice-refund:void:' || p_return_id::text,
          'عكس مرتجع مبيعات'
        );
      end if;
    end if;

    update public.invoice_refunds
    set status = 'voided',
        voided_at = now(),
        void_reason = 'عكس مرتجع مبيعات'
    where id = v_refund.id;
  end if;

  update public.return_records
  set status = 'voided',
      voided_at = now(),
      voided_by = auth.uid(),
      void_reason = coalesce(void_reason, 'عكس مرتجع مبيعات'),
      updated_at = now()
  where id = p_return_id;

  v_new_total := v_invoice.total + coalesce(v_return.total_amount, 0);

  select coalesce(sum(total_amount), 0)
  into v_remaining
  from public.return_records
  where invoice_id = v_invoice.id
    and user_id = auth.uid()
    and type = 'sale'
    and status = 'active';

  update public.invoices
  set total = v_new_total,
      paid = least(
        v_new_total,
        down_payment + coalesce((
          select sum(p.amount)
          from public.payments p
          where p.invoice_id = id
            and p.user_id = auth.uid()
            and not coalesce(p.voided, false)
        ), 0)
      ),
      status = case
        when v_remaining > 0 and v_remaining >= v_new_total then 'returned_full'
        when v_remaining > 0 then 'returned_partial'
        when paid >= v_new_total then 'paid'
        else 'pending'
      end,
      updated_at = now()
  where id = v_invoice.id
    and user_id = auth.uid();
end;
$$;

revoke all on function public.create_sale_return(uuid,text,jsonb,uuid) from public, anon;
grant execute on function public.create_sale_return(uuid,text,jsonb,uuid) to authenticated;
revoke all on function public.create_sale_return_with_refund(uuid,text,jsonb,text,text,text,uuid) from public, anon;
grant execute on function public.create_sale_return_with_refund(uuid,text,jsonb,text,text,text,uuid) to authenticated;
revoke all on function public.delete_sale_return_with_reversal(uuid) from public, anon;
grant execute on function public.delete_sale_return_with_reversal(uuid) to authenticated;

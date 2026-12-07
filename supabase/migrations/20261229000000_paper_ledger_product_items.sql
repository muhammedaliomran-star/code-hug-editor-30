-- Historical product snapshots for paper-ledger payments.
-- These rows are isolated from invoices, inventory, treasury, and live profit reports.

create table if not exists public.customer_legacy_paper_payment_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payment_id uuid not null references public.customer_legacy_paper_payments(id) on delete cascade,
  product_name text not null check (length(trim(product_name)) > 0),
  quantity numeric(12,3) not null check (quantity > 0),
  purchase_unit_amount bigint not null check (purchase_unit_amount >= 0),
  sale_unit_amount bigint not null check (sale_unit_amount >= 0),
  purchase_total bigint not null check (purchase_total >= 0),
  sale_total bigint not null check (sale_total >= 0),
  profit_amount bigint not null,
  profit_percentage numeric(12,2) not null,
  created_at timestamptz not null default now()
);

alter table public.customer_legacy_paper_payment_items enable row level security;

drop policy if exists "Users read own paper payment items"
on public.customer_legacy_paper_payment_items;

create policy "Users read own paper payment items"
on public.customer_legacy_paper_payment_items
for select to authenticated
using (user_id = auth.uid());

revoke all on public.customer_legacy_paper_payment_items from anon, authenticated;
grant select on public.customer_legacy_paper_payment_items to authenticated;

create or replace function public.record_customer_legacy_paper_payment(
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
  v_customer public.customers;
  v_amount bigint;
  v_notes text := nullif(trim(p_notes), '');
  v_row public.customer_legacy_paper_payments;
  v_item jsonb;
  v_name text;
  v_quantity numeric;
  v_purchase_unit bigint;
  v_sale_unit bigint;
  v_purchase_total bigint;
  v_sale_total bigint;
  v_profit bigint;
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

  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then
    raise exception 'بيانات المنتجات غير صحيحة';
  end if;

  select * into v_customer
  from public.customers
  where id = p_customer_id and user_id = auth.uid();

  if not found then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if p_operation_id is not null then
    select * into v_row
    from public.customer_legacy_paper_payments
    where user_id = auth.uid() and operation_id = p_operation_id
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
        'items_count', (select count(*) from public.customer_legacy_paper_payment_items where payment_id = v_row.id),
        'idempotent_replay', true
      );
    end if;
  end if;

  insert into public.customer_legacy_paper_payments (
    user_id, customer_id, paper_month, paid_date, amount, notes, operation_id
  ) values (
    auth.uid(), p_customer_id, date_trunc('month', p_paid_date)::date,
    p_paid_date, v_amount, v_notes, p_operation_id
  ) returning * into v_row;

  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_name := nullif(trim(v_item->>'product_name'), '');
    v_quantity := coalesce(nullif(v_item->>'quantity', '')::numeric, 0);
    v_purchase_unit := round(coalesce(nullif(v_item->>'purchase_unit_amount', '')::numeric, 0) * 100)::bigint;
    v_sale_unit := round(coalesce(nullif(v_item->>'sale_unit_amount', '')::numeric, 0) * 100)::bigint;

    if v_name is null or v_quantity <= 0 or v_purchase_unit < 0 or v_sale_unit < 0 then
      raise exception 'بيانات المنتج غير مكتملة أو غير صحيحة';
    end if;

    v_purchase_total := round(v_quantity * v_purchase_unit)::bigint;
    v_sale_total := round(v_quantity * v_sale_unit)::bigint;
    v_profit := v_sale_total - v_purchase_total;

    insert into public.customer_legacy_paper_payment_items (
      user_id, payment_id, product_name, quantity,
      purchase_unit_amount, sale_unit_amount,
      purchase_total, sale_total, profit_amount, profit_percentage
    ) values (
      auth.uid(), v_row.id, v_name, v_quantity,
      v_purchase_unit, v_sale_unit,
      v_purchase_total, v_sale_total, v_profit,
      case when v_sale_total > 0 then round((v_profit::numeric / v_sale_total) * 100, 2) else 0 end
    );
  end loop;

  return jsonb_build_object(
    'id', v_row.id,
    'paper_month', v_row.paper_month,
    'paid_date', v_row.paid_date,
    'amount_cents', v_row.amount,
    'notes', v_row.notes,
    'operation_id', v_row.operation_id,
    'items_count', (select count(*) from public.customer_legacy_paper_payment_items where payment_id = v_row.id),
    'idempotent_replay', false
  );
exception
  when unique_violation then
    if p_operation_id is not null then
      select * into v_row
      from public.customer_legacy_paper_payments
      where user_id = auth.uid() and operation_id = p_operation_id;

      if found then
        return jsonb_build_object(
          'id', v_row.id,
          'paper_month', v_row.paper_month,
          'paid_date', v_row.paid_date,
          'amount_cents', v_row.amount,
          'notes', v_row.notes,
          'operation_id', v_row.operation_id,
          'items_count', (select count(*) from public.customer_legacy_paper_payment_items where payment_id = v_row.id),
          'idempotent_replay', true
        );
      end if;
    end if;
    raise;
end;
$$;

revoke all on function public.record_customer_legacy_paper_payment(uuid, date, numeric, text, uuid, jsonb) from public, anon;
grant execute on function public.record_customer_legacy_paper_payment(uuid, date, numeric, text, uuid, jsonb) to authenticated;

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
        where p.installment_id = li.id and p.user_id = auth.uid() and p.voided_at is null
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
        'void_reason', pp.void_reason,
        'items', coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', pi.id,
            'product_name', pi.product_name,
            'quantity', pi.quantity,
            'purchase_unit_amount_cents', pi.purchase_unit_amount,
            'sale_unit_amount_cents', pi.sale_unit_amount,
            'purchase_total_cents', pi.purchase_total,
            'sale_total_cents', pi.sale_total,
            'profit_amount_cents', pi.profit_amount,
            'profit_percentage', pi.profit_percentage
          ) order by pi.created_at)
          from public.customer_legacy_paper_payment_items pi
          where pi.payment_id = pp.id and pi.user_id = auth.uid()
        ), '[]'::jsonb)
      ) order by pp.paper_month desc, pp.paid_date desc, pp.created_at desc)
      from public.customer_legacy_paper_payments pp
      where pp.customer_id = v_customer.id and pp.user_id = auth.uid()
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_customer_paper_ledger(uuid) from public, anon;
grant execute on function public.get_customer_paper_ledger(uuid) to authenticated;

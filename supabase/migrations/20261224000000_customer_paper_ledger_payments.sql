create table if not exists public.customer_legacy_paper_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  paper_month date not null,
  paid_date date not null,
  amount bigint not null check (amount > 0),
  notes text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text
);

alter table public.customer_legacy_paper_payments enable row level security;

drop policy if exists "Users read own paper ledger payments"
on public.customer_legacy_paper_payments;

create policy "Users read own paper ledger payments"
on public.customer_legacy_paper_payments
for select to authenticated
using (user_id = auth.uid());

revoke all on public.customer_legacy_paper_payments from anon, authenticated;
grant select on public.customer_legacy_paper_payments to authenticated;

create or replace function public.record_customer_legacy_paper_payment(
  p_customer_id uuid,
  p_paper_month date,
  p_paid_date date,
  p_amount numeric,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.customers;
  v_amount bigint;
  v_row public.customer_legacy_paper_payments;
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

  if p_paper_month is null or p_paid_date is null then
    raise exception 'شهر السداد وتاريخ السداد مطلوبان';
  end if;

  v_amount := round(coalesce(p_amount, 0) * 100)::bigint;
  if v_amount <= 0 then
    raise exception 'مبلغ السداد يجب أن يكون أكبر من صفر';
  end if;

  insert into public.customer_legacy_paper_payments (
    user_id, customer_id, paper_month, paid_date, amount, notes
  ) values (
    auth.uid(), p_customer_id, date_trunc('month', p_paper_month)::date,
    p_paid_date, v_amount, nullif(trim(p_notes), '')
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'paper_month', v_row.paper_month,
    'paid_date', v_row.paid_date,
    'amount_cents', v_row.amount,
    'notes', v_row.notes
  );
end;
$$;

revoke all on function public.record_customer_legacy_paper_payment(uuid, date, date, numeric, text) from public, anon;
grant execute on function public.record_customer_legacy_paper_payment(uuid, date, date, numeric, text) to authenticated;

create or replace function public.get_customer_account_details(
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
    'invoices', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.created_at desc)
      from public.invoices i
      where i.customer_id = v_customer.id and i.user_id = auth.uid()
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.paid_at desc)
      from public.payments p
      join public.invoices i on i.id = p.invoice_id
      where i.customer_id = v_customer.id
        and i.user_id = auth.uid()
        and p.user_id = auth.uid()
    ), '[]'::jsonb),
    'legacy_installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', li.id,
        'installment_number', li.installment_number,
        'due_date', li.due_date,
        'amount_cents', li.amount,
        'paid_amount_cents', coalesce(lp.paid_total, 0),
        'remaining_cents', greatest(li.amount - coalesce(lp.paid_total, 0), 0),
        'payments', coalesce((
          select jsonb_agg(jsonb_build_object(
            'amount_cents', p2.amount,
            'paid_at', p2.paid_at,
            'notes', p2.notes
          ) order by p2.paid_at)
          from public.customer_legacy_installment_payments p2
          where p2.installment_id = li.id
            and p2.user_id = auth.uid()
            and p2.voided_at is null
        ), '[]'::jsonb),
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
        'notes', pp.notes
      ) order by pp.paper_month desc, pp.paid_date desc)
      from public.customer_legacy_paper_payments pp
      where pp.customer_id = v_customer.id
        and pp.user_id = auth.uid()
        and pp.voided_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_customer_account_details(uuid) from public, anon;
grant execute on function public.get_customer_account_details(uuid) to authenticated;

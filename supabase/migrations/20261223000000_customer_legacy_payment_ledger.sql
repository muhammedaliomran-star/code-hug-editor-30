create table if not exists public.customer_legacy_installment_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  installment_id uuid not null references public.customer_legacy_installments(id) on delete cascade,
  amount bigint not null check (amount > 0),
  paid_at date not null,
  notes text,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  void_reason text
);

alter table public.customer_legacy_installment_payments enable row level security;

drop policy if exists "Users read own legacy installment payments"
on public.customer_legacy_installment_payments;

create policy "Users read own legacy installment payments"
on public.customer_legacy_installment_payments
for select to authenticated
using (user_id = auth.uid());

revoke all on public.customer_legacy_installment_payments from anon, authenticated;
grant select on public.customer_legacy_installment_payments to authenticated;

insert into public.customer_legacy_installment_payments (
  user_id, installment_id, amount, paid_at, notes
)
select
  li.user_id, li.id, li.paid_amount,
  coalesce(li.paid_at::date, current_date),
  'ترحيل سداد سابق من جدول الأقساط القديم'
from public.customer_legacy_installments li
where li.paid_amount > 0
  and not exists (
    select 1 from public.customer_legacy_installment_payments lp
    where lp.installment_id = li.id
  );

drop function if exists public.record_customer_legacy_installment_payment(uuid, numeric);

create or replace function public.record_customer_legacy_installment_payment(
  p_installment_id uuid,
  p_amount numeric default null,
  p_paid_date date default current_date,
  p_notes text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.customer_legacy_installments;
  v_amount bigint;
  v_paid bigint;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_row
  from public.customer_legacy_installments
  where id = p_installment_id and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'قسط الحساب القديم غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  select coalesce(sum(lp.amount), 0)
  into v_paid
  from public.customer_legacy_installment_payments lp
  where lp.installment_id = v_row.id
    and lp.user_id = auth.uid()
    and lp.voided_at is null;

  v_amount := round(coalesce(p_amount, (v_row.amount - v_paid)::numeric / 100) * 100)::bigint;
  if v_amount <= 0 or v_amount > (v_row.amount - v_paid) then
    raise exception 'قيمة السداد أكبر من المتبقي أو غير صحيحة';
  end if;

  insert into public.customer_legacy_installment_payments (
    user_id, installment_id, amount, paid_at, notes
  ) values (
    auth.uid(), v_row.id, v_amount,
    coalesce(p_paid_date, current_date),
    nullif(trim(p_notes), '')
  );

  v_paid := v_paid + v_amount;

  return jsonb_build_object(
    'id', v_row.id,
    'installment_number', v_row.installment_number,
    'due_date', v_row.due_date,
    'amount_cents', v_row.amount,
    'paid_amount_cents', v_paid,
    'remaining_cents', greatest(v_row.amount - v_paid, 0),
    'status', case
      when v_paid >= v_row.amount then 'paid'
      when v_paid > 0 then 'partial'
      when v_row.due_date < current_date then 'overdue'
      else 'upcoming'
    end
  );
end;
$$;

revoke all on function public.record_customer_legacy_installment_payment(uuid, numeric, date, text) from public, anon;
grant execute on function public.record_customer_legacy_installment_payment(uuid, numeric, date, text) to authenticated;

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
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_customer_account_details(uuid) from public, anon;
grant execute on function public.get_customer_account_details(uuid) to authenticated;

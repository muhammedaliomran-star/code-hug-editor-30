-- Phase 1: data model for customers' paper-based installment plans.
-- This migration does not create invoices, payments, treasury movements, or stock movements.

create table if not exists public.legacy_installment_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete restrict,
  plan_name text not null default 'أقساط سابقة',
  source text not null default 'paper_ledger'
    check (source in ('paper_ledger', 'manual', 'import')),
  original_amount bigint not null default 0 check (original_amount >= 0),
  paid_amount bigint not null default 0 check (paid_amount >= 0),
  remaining_amount bigint not null default 0 check (remaining_amount >= 0),
  monthly_amount bigint not null default 0 check (monthly_amount >= 0),
  first_due_date date,
  last_paid_date date,
  next_due_date date,
  status text not null default 'active'
    check (status in ('active', 'paid', 'cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint legacy_installment_plan_amounts_check
    check (paid_amount <= original_amount and remaining_amount <= original_amount)
);

create table if not exists public.legacy_installments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan_id uuid not null references public.legacy_installment_plans(id) on delete cascade,
  installment_number integer not null check (installment_number > 0),
  due_date date not null,
  amount bigint not null check (amount > 0),
  paid_amount bigint not null default 0 check (paid_amount >= 0),
  paid_at timestamptz,
  status text not null default 'due'
    check (status in ('due', 'paid', 'partial', 'overdue', 'waived')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint legacy_installment_paid_amount_check
    check (paid_amount <= amount),
  constraint legacy_installment_plan_number_unique
    unique (plan_id, installment_number),
  constraint legacy_installment_plan_date_unique
    unique (plan_id, due_date)
);

create index if not exists legacy_installment_plans_customer_idx
  on public.legacy_installment_plans(user_id, customer_id, status, next_due_date);

create index if not exists legacy_installments_plan_status_idx
  on public.legacy_installments(user_id, plan_id, status, due_date);

create index if not exists legacy_installments_due_date_idx
  on public.legacy_installments(user_id, due_date, status);

create or replace function public.touch_legacy_installment_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists touch_legacy_installment_plans_updated_at
  on public.legacy_installment_plans;
create trigger touch_legacy_installment_plans_updated_at
before update on public.legacy_installment_plans
for each row execute function public.touch_legacy_installment_updated_at();

drop trigger if exists touch_legacy_installments_updated_at
  on public.legacy_installments;
create trigger touch_legacy_installments_updated_at
before update on public.legacy_installments
for each row execute function public.touch_legacy_installment_updated_at();

alter table public.legacy_installment_plans enable row level security;
alter table public.legacy_installments enable row level security;

drop policy if exists legacy_installment_plans_select on public.legacy_installment_plans;
create policy legacy_installment_plans_select
on public.legacy_installment_plans
for select to authenticated
using (user_id = auth.uid());

drop policy if exists legacy_installment_plans_insert on public.legacy_installment_plans;
create policy legacy_installment_plans_insert
on public.legacy_installment_plans
for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.customers c
    where c.id = customer_id
      and c.user_id = auth.uid()
  )
);

drop policy if exists legacy_installment_plans_update on public.legacy_installment_plans;
create policy legacy_installment_plans_update
on public.legacy_installment_plans
for update to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.customers c
    where c.id = customer_id
      and c.user_id = auth.uid()
  )
);

drop policy if exists legacy_installment_plans_delete on public.legacy_installment_plans;
create policy legacy_installment_plans_delete
on public.legacy_installment_plans
for delete to authenticated
using (user_id = auth.uid());

drop policy if exists legacy_installments_select on public.legacy_installments;
create policy legacy_installments_select
on public.legacy_installments
for select to authenticated
using (user_id = auth.uid());

drop policy if exists legacy_installments_insert on public.legacy_installments;
create policy legacy_installments_insert
on public.legacy_installments
for insert to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.legacy_installment_plans p
    where p.id = plan_id
      and p.user_id = auth.uid()
  )
);

drop policy if exists legacy_installments_update on public.legacy_installments;
create policy legacy_installments_update
on public.legacy_installments
for update to authenticated
using (user_id = auth.uid())
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.legacy_installment_plans p
    where p.id = plan_id
      and p.user_id = auth.uid()
  )
);

drop policy if exists legacy_installments_delete on public.legacy_installments;
create policy legacy_installments_delete
on public.legacy_installments
for delete to authenticated
using (user_id = auth.uid());

grant select, insert, update, delete
on public.legacy_installment_plans, public.legacy_installments
to authenticated;

revoke all on function public.touch_legacy_installment_updated_at() from public, anon;
grant execute on function public.touch_legacy_installment_updated_at() to authenticated;

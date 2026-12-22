-- Flexible customer-level repayment plans.
-- A plan is configuration only; it never mutates historical invoices or payments.
create table if not exists public.customer_installment_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  mode text not null default 'flexible' check (mode in ('flexible', 'fixed')),
  monthly_amount_cents bigint not null check (monthly_amount_cents > 0),
  target_months integer not null check (target_months > 0),
  first_due_date date not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users(id)
);

create unique index if not exists customer_installment_plans_one_active
  on public.customer_installment_plans(customer_id) where is_active;

alter table public.customer_installment_plans enable row level security;
drop policy if exists "Users manage own customer installment plans" on public.customer_installment_plans;
create policy "Users manage own customer installment plans"
  on public.customer_installment_plans for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.get_customer_installment_plan(p_customer_id uuid)
returns jsonb
language plpgsql stable security invoker set search_path = public
as $$
declare v_plan public.customer_installment_plans;
begin
  select * into v_plan
  from public.customer_installment_plans
  where customer_id = p_customer_id and user_id = auth.uid() and is_active
  order by updated_at desc limit 1;

  if v_plan.id is null then return null; end if;
  return jsonb_build_object(
    'id', v_plan.id,
    'customer_id', v_plan.customer_id,
    'mode', v_plan.mode,
    'monthly_amount_cents', v_plan.monthly_amount_cents,
    'target_months', v_plan.target_months,
    'first_due_date', v_plan.first_due_date,
    'is_active', v_plan.is_active,
    'updated_at', v_plan.updated_at
  );
end;
$$;

create or replace function public.upsert_customer_installment_plan(
  p_customer_id uuid,
  p_monthly_amount numeric,
  p_target_months integer,
  p_first_due_date date,
  p_mode text default 'flexible'
)
returns jsonb
language plpgsql security invoker set search_path = public
as $$
declare v_user uuid := auth.uid(); v_plan public.customer_installment_plans;
begin
  if not exists (select 1 from public.customers where id = p_customer_id and user_id = v_user) then
    raise exception 'العميل غير موجود أو لا تملك صلاحية تعديله';
  end if;
  if coalesce(p_monthly_amount, 0) <= 0 then raise exception 'مبلغ القسط يجب أن يكون أكبر من صفر'; end if;
  if coalesce(p_target_months, 0) <= 0 then raise exception 'عدد الشهور يجب أن يكون أكبر من صفر'; end if;
  if p_first_due_date is null then raise exception 'تاريخ أول قسط مطلوب'; end if;
  if coalesce(p_mode, 'flexible') not in ('flexible', 'fixed') then raise exception 'نوع خطة السداد غير صحيح'; end if;

  update public.customer_installment_plans
  set is_active = false, updated_at = now()
  where customer_id = p_customer_id and user_id = v_user and is_active;

  insert into public.customer_installment_plans (
    user_id, customer_id, mode, monthly_amount_cents, target_months, first_due_date, created_by
  ) values (
    v_user, p_customer_id, coalesce(p_mode, 'flexible'), round(p_monthly_amount * 100), p_target_months, p_first_due_date, v_user
  ) returning * into v_plan;

  return jsonb_build_object(
    'id', v_plan.id,
    'customer_id', v_plan.customer_id,
    'mode', v_plan.mode,
    'monthly_amount_cents', v_plan.monthly_amount_cents,
    'target_months', v_plan.target_months,
    'first_due_date', v_plan.first_due_date,
    'is_active', v_plan.is_active,
    'updated_at', v_plan.updated_at
  );
end;
$$;

revoke all on function public.get_customer_installment_plan(uuid) from public;
revoke all on function public.upsert_customer_installment_plan(uuid, numeric, integer, date, text) from public;
grant execute on function public.get_customer_installment_plan(uuid) to authenticated;
grant execute on function public.upsert_customer_installment_plan(uuid, numeric, integer, date, text) to authenticated;
grant select, insert, update on public.customer_installment_plans to authenticated;

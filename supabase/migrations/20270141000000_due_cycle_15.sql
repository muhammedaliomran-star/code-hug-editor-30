-- دورة الاستحقاق من 15 إلى 15:
-- الاستحقاق الفعلي لأي قسط هو يوم 15 من الشهر، مهما كان due_day المسجّل في
-- البيانات (مثال: استحقاق مسجّل 19/12 يُعتبر مستحقًا في 15/12، فيبدأ التأخير
-- من 16/12 وتُحسب أيامه من 15/12).
--
-- 1) توحيد تواريخ استحقاق الأقساط القائمة على يوم 15.
-- 2) إعادة تعريف دالة المتأخرين get_overdue_customers بالتقريب نفسه
--    (وخصوصًا للفواتير whose first_due_date ليس يوم 15).
-- 3) التوليد المستقبلي يبدأ من يوم 15 ثابت:
--      - generate_missing_legacy_installment_schedules (الأرصدة الافتتاحية)
--      - ensure_customer_legacy_installment_schedule (عند فتح بروفايل العميل)

-- ── 1) توحيد البيانات القائمة ─────────────────────────────────────────────────
update public.customer_legacy_installments
set due_date = make_date(extract(year from due_date)::integer, extract(month from due_date)::integer, 15)
where extract(day from due_date) <> 15;

-- ── 2) كارت وفلتر «المتأخرون» ────────────────────────────────────────────────
create or replace function public.get_overdue_customers()
returns table (
  customer_id uuid,
  days_late integer,
  overdue_amount bigint,
  source text
)
language sql
security definer
set search_path = public
stable
as $$
with inv as (
  select
    i.customer_id,
    greatest(0, i.total - i.down_payment)   as credit,
    greatest(0, i.monthly_installment)       as inst,
    greatest(0, i.paid - i.down_payment)     as paid_pool,
    i.first_due_date
  from public.invoices i
  where i.user_id = auth.uid()
    and i.monthly_installment > 0
    and i.paid < i.total
    and greatest(0, i.total - i.down_payment) > 0
    and coalesce(i.deleted, false) = false
    and coalesce(i.archived, false) = false
    and coalesce(i.status, 'pending') <> 'cancelled'
    and i.first_due_date is not null
),
base as (
  select
    v.customer_id,
    v.credit,
    v.inst,
    v.paid_pool,
    floor(v.paid_pool::numeric / nullif(v.inst, 0))::integer as paid_rows,
    v.first_due_date
  from inv v
  where v.paid_pool < v.credit
),
calc as (
  select
    b.customer_id,
    b.credit,
    b.inst,
    b.paid_pool,
    least(b.credit, b.paid_rows * b.inst) as cum_before,
    (b.first_due_date + make_interval(months => b.paid_rows))::date as due0
  from base b
),
calc_norm as (
  -- دورة 15 ← 15: الاستحقاق الفعلي يوم 15 من شهر تاريخ الاستحقاق
  select
    c.*,
    make_date(extract(year from c.due0)::integer, extract(month from c.due0)::integer, 15) as due_norm
  from calc c
),
invoice_overdue as (
  select
    c.customer_id,
    (current_date - c.due_norm)::integer as days_late,
    greatest(0, least(c.credit - c.cum_before, c.inst) - (c.paid_pool - c.cum_before)) as overdue_amount,
    'invoice'::text as source
  from calc_norm c
  where c.due_norm < current_date
),
legacy_raw as (
  select
    l.customer_id,
    l.amount,
    l.paid_amount,
    make_date(extract(year from l.due_date)::integer, extract(month from l.due_date)::integer, 15) as due_norm
  from public.customer_legacy_installments l
  where l.user_id = auth.uid()
    and l.amount > l.paid_amount
),
legacy_overdue as (
  select
    l.customer_id,
    (current_date - l.due_norm)::integer as days_late,
    greatest(l.amount - l.paid_amount, 0) as overdue_amount,
    'legacy'::text as source
  from legacy_raw l
  where l.due_norm < current_date
)
select
  u.customer_id,
  max(u.days_late)::integer as days_late,
  sum(u.overdue_amount)::bigint as overdue_amount,
  case when count(distinct u.source) > 1 then 'both' else min(u.source) end as source
from (
  select * from invoice_overdue
  union all
  select * from legacy_overdue
) u
where u.days_late > 0
group by u.customer_id;
$$;

revoke all on function public.get_overdue_customers() from public, anon;
grant execute on function public.get_overdue_customers() to authenticated;

-- ── 3) توليد جدول الأقساط: أول قسط يوم 15 ثابت ──────────────────────────────
create or replace function public.generate_missing_legacy_installment_schedules(
  p_monthly numeric default 500
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_monthly bigint;
  v_customer public.customers%rowtype;
  v_total bigint;
  v_day integer;
  v_first_due date;
  v_rows integer;
  v_customers integer := 0;
  v_installments integer := 0;
begin
  if v_user is null then
    raise exception 'يجب تسجيل الدخول';
  end if;
  if p_monthly is null or p_monthly <= 0 then
    raise exception 'قيمة القسط الشهري يجب أن تكون أكبر من صفر';
  end if;

  v_monthly := round(p_monthly * 100)::bigint;

  for v_customer in
    select c.*
    from public.customers c
    where c.user_id = v_user
      and coalesce(c.opening_balance, 0) > 0
      and not exists (
        select 1 from public.customer_legacy_installments l
        where l.customer_id = c.id and l.user_id = v_user
      )
      -- الرصيد الفعلي لسه مدين (نفس معادلة كشف الحساب)
      and greatest(0,
        coalesce(c.opening_balance, 0)
        + coalesce((select sum(i.total) from public.invoices i
                     where i.user_id = v_user and i.customer_id = c.id
                       and coalesce(i.deleted,false) = false
                       and coalesce(i.archived,false) = false
                       and coalesce(i.status,'pending') <> 'cancelled'), 0)
        - coalesce((select sum(i.paid) from public.invoices i
                     where i.user_id = v_user and i.customer_id = c.id
                       and coalesce(i.deleted,false) = false
                       and coalesce(i.archived,false) = false
                       and coalesce(i.status,'pending') <> 'cancelled'), 0)
        - coalesce((select sum(pv.amount) from public.payment_vouchers pv
                     where pv.user_id = v_user and pv.customer_id = c.id
                       and pv.type = 'receipt' and pv.payment_id is null
                       and pv.invoice_id is null
                       and coalesce(pv.status,'active') = 'active'), 0)
        - coalesce(c.balance_adjustment, 0)
      ) > 0
    order by c.id
  loop
    v_total := greatest(coalesce(v_customer.opening_balance, 0), 0)::bigint;
    if v_total <= 0 then
      continue;
    end if;

    -- دورة الاستحقاق من 15 إلى 15: أول قسط يوم 15 من الشهر الحالي،
    -- ولو عدّى اليوم يبقى يوم 15 من الشهر اللي بعده.
    v_day := 15;
    v_first_due := make_date(
      extract(year from current_date)::integer,
      extract(month from current_date)::integer,
      v_day
    );
    if v_first_due < current_date then
      v_first_due := (v_first_due + interval '1 month')::date;
    end if;

    with schedule as (
      select
        n,
        least(
          v_monthly,
          v_total - coalesce(
            sum(v_monthly) over (order by n rows between unbounded preceding and 1 preceding),
            0
          )
        ) as installment_amount
      from generate_series(1, ceil(v_total::numeric / v_monthly)::integer) as g(n)
    )
    insert into public.customer_legacy_installments (
      user_id, customer_id, installment_number, due_date, amount
    )
    select
      v_user,
      v_customer.id,
      n,
      (v_first_due + ((n - 1) * interval '1 month'))::date,
      installment_amount
    from schedule
    where installment_amount > 0;

    get diagnostics v_rows = row_count;
    if v_rows > 0 then
      v_customers := v_customers + 1;
      v_installments := v_installments + v_rows;
    end if;
  end loop;

  return jsonb_build_object(
    'customers', v_customers,
    'installments', v_installments,
    'monthly', p_monthly
  );
end;
$$;

revoke all on function public.generate_missing_legacy_installment_schedules(numeric) from public, anon;
grant execute on function public.generate_missing_legacy_installment_schedules(numeric) to authenticated;

-- ── 4) توليد جدول قاعدة واحدة: أول قسط يوم 15 ثابت ──────────────────────────
create or replace function public.ensure_customer_legacy_installment_schedule(
  p_customer_id uuid,
  p_monthly_installment numeric,
  p_first_due_date date default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_customer public.customers;
  v_monthly bigint;
  v_total bigint;
  v_due_day integer;
  v_first_due date;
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

  v_monthly := round(coalesce(p_monthly_installment, 0) * 100)::bigint;
  v_total := greatest(coalesce(v_customer.opening_balance, 0), 0)::bigint;

  if v_total = 0 then
    return '[]'::jsonb;
  end if;
  if v_monthly <= 0 then
    raise exception 'قيمة القسط الشهري يجب أن تكون أكبر من صفر';
  end if;

  if not exists (
    select 1 from public.customer_legacy_installments
    where customer_id = p_customer_id and user_id = auth.uid()
  ) then
    -- دورة الاستحقاق من 15 إلى 15: الاستحقاق الفعلي يوم 15 ثابت
    v_due_day := 15;
    v_first_due := coalesce(
      p_first_due_date,
      make_date(extract(year from current_date)::integer, extract(month from current_date)::integer, v_due_day)
    );
    if v_first_due < current_date and p_first_due_date is null then
      v_first_due := (v_first_due + interval '1 month')::date;
    end if;

    with schedule as (
      select
        n,
        least(v_monthly, v_total - coalesce(sum(v_monthly) over (order by n rows between unbounded preceding and 1 preceding), 0)) as installment_amount
      from generate_series(1, ceil(v_total::numeric / v_monthly)::integer) as g(n)
    )
    insert into public.customer_legacy_installments (
      user_id, customer_id, installment_number, due_date, amount
    )
    select
      auth.uid(), p_customer_id, n,
      (v_first_due + ((n - 1) * interval '1 month'))::date,
      installment_amount
    from schedule
    where installment_amount > 0;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', id,
      'installment_number', installment_number,
      'due_date', due_date,
      'amount_cents', amount,
      'paid_amount_cents', paid_amount,
      'remaining_cents', greatest(amount - paid_amount, 0),
      'status', case
        when paid_amount >= amount then 'paid'
        when paid_amount > 0 then 'partial'
        when due_date < current_date then 'overdue'
        else 'upcoming'
      end
    ) order by installment_number)
    from public.customer_legacy_installments
    where customer_id = p_customer_id and user_id = auth.uid()
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.ensure_customer_legacy_installment_schedule(uuid, numeric, date) from public, anon;
grant execute on function public.ensure_customer_legacy_installment_schedule(uuid, numeric, date) to authenticated;

-- توليد جدول أقساط للأرصدة الافتتاحية الناقصة.
-- 213 عميل عندهم opening_balance > 0 بس 64 بس عندهم صفوف في
-- customer_legacy_installments (الباقي بيتولد أول مرة يفتح بروفايلهم).
-- ده بيخلّي كارت «المتأخرون» و«القسط القادم» يشتغلوا لكل العملاء من اليوم الأول.
--
-- القواعد (مطابقة لـ ensure_customer_legacy_installment_schedule):
--   * قيمة القسط الافتراضية 500 ج.م (نفس LEGACY_MONTHLY_INSTALLMENT في التطبيق).
--   * يوم الاستحقاق = customers.due_day (مضبوط بين 1 و28).
--   * أول قسط = الشهر الحالي في يوم الاستحقاق، ولو عدّى يبقى الشهر اللي بعده.
--   * الإنشاء idempotent: أي عميل عنده صفوف موجودة يتخطّى.
--   * لا يُنشأ جدول لعميل رصيده الفعلي صفر (مسدد بالكامل).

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

    v_day := least(greatest(coalesce(v_customer.due_day, 1), 1), 28);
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

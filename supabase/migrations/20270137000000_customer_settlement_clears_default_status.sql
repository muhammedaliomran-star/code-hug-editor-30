-- اكتمال تسوية مديونية العميل يُعيد حالته إلى «عادي».
-- دالة apply_customer_balance_adjustment السابقة كانت تحدّث balance_adjustment فقط
-- فتبقى علامة «مماطل» (status = 'defaulter') ظاهرة وحاجزة رغم صفر الرصيد.
-- الحظر في الواجهة صار معتمدًا على الرصيد الفعلي، وهذا التعديل يُنظّف الشارة نفسها.
-- ملاحظة: التجميد اليدوي (frozen) لا يُلغى هنا — يُرفع تلقائيًا بقاعدة الرصيد فقط.

create or replace function public.apply_customer_balance_adjustment(
  p_customer_id uuid,
  p_amount bigint,
  p_kind text default 'write_off',
  p_reason text default 'إعفاء من مديونية العميل',
  p_notes text default null,
  p_operation_id uuid default gen_random_uuid()
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_customer public.customers%rowtype;
  v_existing public.customer_balance_adjustments%rowtype;
  v_gross numeric;
  v_paid numeric;
  v_receipts numeric;
  v_current numeric;
  v_after numeric;
  v_id uuid;
begin
  if v_user is null then raise exception 'يجب تسجيل الدخول'; end if;
  if not (public.has_role(v_user, 'owner') or public.has_role(v_user, 'manager')) then
    raise exception 'لا تملك صلاحية تسوية مديونية العميل';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'قيمة الخصم يجب أن تكون أكبر من صفر'; end if;
  if p_kind not in ('discount', 'write_off') then raise exception 'نوع التسوية غير صحيح'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'سبب التسوية مطلوب'; end if;

  select * into v_existing
  from public.customer_balance_adjustments
  where operation_id = p_operation_id and user_id = v_user;
  if found then
    select coalesce(c.opening_balance, 0)
      + coalesce((select sum(i.total) from public.invoices i where i.user_id = v_user and i.customer_id = p_customer_id and coalesce(i.deleted,false)=false and coalesce(i.archived,false)=false and coalesce(i.status,'pending') <> 'cancelled'), 0)
      - coalesce((select sum(i.paid) from public.invoices i where i.user_id = v_user and i.customer_id = p_customer_id and coalesce(i.deleted,false)=false and coalesce(i.archived,false)=false and coalesce(i.status,'pending') <> 'cancelled'), 0)
      - coalesce((select sum(pv.amount) from public.payment_vouchers pv where pv.user_id = v_user and pv.customer_id = p_customer_id and pv.type = 'receipt' and pv.payment_id is null and coalesce(pv.status,'active')='active'), 0)
      - coalesce(c.balance_adjustment, 0)
      into v_current
    from public.customers c where c.id = p_customer_id and c.user_id = v_user;
    return jsonb_build_object('adjustment_id', v_existing.id, 'applied_amount', v_existing.amount, 'balance_after', greatest(0, coalesce(v_current,0)), 'idempotent', true);
  end if;

  select * into v_customer from public.customers where id = p_customer_id and user_id = v_user for update;
  if not found then raise exception 'العميل غير موجود'; end if;

  select coalesce(sum(i.total),0), coalesce(sum(i.paid),0)
    into v_gross, v_paid
  from public.invoices i
  where i.user_id = v_user and i.customer_id = p_customer_id
    and coalesce(i.deleted,false)=false and coalesce(i.archived,false)=false
    and coalesce(i.status,'pending') <> 'cancelled';
  select coalesce(sum(pv.amount),0) into v_receipts
  from public.payment_vouchers pv
  where pv.user_id = v_user and pv.customer_id = p_customer_id
    and pv.type = 'receipt' and pv.payment_id is null and coalesce(pv.status,'active')='active';

  v_current := greatest(0, coalesce(v_customer.opening_balance,0) + v_gross - v_paid - v_receipts - coalesce(v_customer.balance_adjustment,0));
  if p_amount > v_current then raise exception 'قيمة التسوية أكبر من مديونية العميل الحالية'; end if;
  v_after := v_current - p_amount;

  v_id := gen_random_uuid();
  insert into public.customer_balance_adjustments(id,user_id,customer_id,amount,kind,reason,notes,operation_id,created_by)
  values (v_id,v_user,p_customer_id,p_amount,p_kind,trim(p_reason),nullif(trim(p_notes),''),p_operation_id,v_user);
  update public.customers set balance_adjustment = coalesce(balance_adjustment,0) + p_amount, updated_at = now()
  where id = p_customer_id and user_id = v_user;

  -- ★ الإضافة الجديدة: اكتملت التسوية (الرصيد = صفر) → نُعيد الحالة إلى «عادي»
  --   حتى لا تبقى علامة «مماطل» ظاهرة/حاجزة رغم صفر المديونية.
  if v_after <= 0 and v_customer.status = 'defaulter' then
    update public.customers set status = 'neutral', updated_at = now()
    where id = p_customer_id and user_id = v_user;
  end if;

  insert into public.audit_logs(user_id, action, module, severity, staff_name, entity_id, entity_name, title, details, old_value, new_value, created_at)
  values (v_user, case when p_kind='write_off' then 'CUSTOMER_DEBT_WRITE_OFF' else 'CUSTOMER_DEBT_DISCOUNT' end,
    'customers', 'warning', 'المستخدم المصادق عليه', p_customer_id::text, v_customer.name,
    case when p_kind='write_off' then 'إعفاء من مديونية العميل' else 'خصم من مديونية العميل' end,
    trim(p_reason) || coalesce(' — ' || nullif(trim(p_notes),''), ''), v_current::text, v_after::text, now());

  return jsonb_build_object('adjustment_id', v_id, 'applied_amount', p_amount, 'balance_after', v_after, 'idempotent', false);
end;
$$;

revoke all on function public.apply_customer_balance_adjustment(uuid,bigint,text,text,text,uuid) from public, anon;
grant execute on function public.apply_customer_balance_adjustment(uuid,bigint,text,text,text,uuid) to authenticated;

-- تنظيف لمرة واحدة: عُملاء سبقت تسوية حسابهم بالكامل وبقوا على حالة «مماطل».
update public.customers c
set status = 'neutral', updated_at = now()
where c.status = 'defaulter'
  and greatest(0,
        coalesce(c.opening_balance, 0)
        + coalesce((select sum(i.total) from public.invoices i where i.user_id = c.user_id and i.customer_id = c.id and coalesce(i.deleted,false)=false and coalesce(i.archived,false)=false and coalesce(i.status,'pending') <> 'cancelled'), 0)
        - coalesce((select sum(i.paid) from public.invoices i where i.user_id = c.user_id and i.customer_id = c.id and coalesce(i.deleted,false)=false and coalesce(i.archived,false)=false and coalesce(i.status,'pending') <> 'cancelled'), 0)
        - coalesce((select sum(pv.amount) from public.payment_vouchers pv where pv.user_id = c.user_id and pv.customer_id = c.id and pv.type = 'receipt' and pv.payment_id is null and coalesce(pv.status,'active')='active'), 0)
        - coalesce(c.balance_adjustment, 0)
      ) <= 0;

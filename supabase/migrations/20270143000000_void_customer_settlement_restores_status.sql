-- الرجوع في تسوية مديونية العميل يُعيد شارة «مماطل» إذا كانت التسوية قد أزالتها
-- عند إصبح الرصيد صفرًا (apply_customer_balance_adjustment يحوّل defaulter → neutral).
-- المبلغ يُعاد دائمًا إلى balance_adjustment بدون أي حركة في الخزينة.

create or replace function public.void_customer_balance_adjustment(
  p_adjustment_id uuid,
  p_reason text default 'إلغاء تسوية مديونية العميل'
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_adj public.customer_balance_adjustments%rowtype;
  v_customer_name text;
begin
  if v_user is null then raise exception 'يجب تسجيل الدخول'; end if;
  if not (public.has_role(v_user, 'owner') or public.has_role(v_user, 'manager')) then
    raise exception 'لا تملك صلاحية إلغاء تسوية مديونية العميل';
  end if;
  select * into v_adj from public.customer_balance_adjustments
    where id = p_adjustment_id and user_id = v_user for update;
  if not found then raise exception 'تسوية المديونية غير موجودة'; end if;
  if v_adj.status = 'voided' then return jsonb_build_object('voided', true, 'idempotent', true); end if;
  select name into v_customer_name from public.customers where id = v_adj.customer_id and user_id = v_user;
  update public.customer_balance_adjustments set status='voided', voided_by=v_user, voided_at=now(), void_reason=nullif(trim(p_reason),'') where id=v_adj.id;
  update public.customers set balance_adjustment = greatest(0, coalesce(balance_adjustment,0)-v_adj.amount), updated_at=now() where id=v_adj.customer_id and user_id=v_user;

  -- إعادة شارة «مماطل» إذا عاد العميل متأخرًا بعد الرجوع في التسوية
  if exists (select 1 from public.get_overdue_customers() where customer_id = v_adj.customer_id)
     and exists (select 1 from public.customers where id = v_adj.customer_id and user_id = v_user and status = 'neutral') then
    update public.customers set status = 'defaulter', updated_at = now()
    where id = v_adj.customer_id and user_id = v_user;
  end if;

  insert into public.audit_logs(user_id, action, module, severity, staff_name, entity_id, entity_name, title, details, old_value, new_value, created_at)
  values (v_user, 'CUSTOMER_DEBT_DISCOUNT_VOID', 'customers', 'warning', 'المستخدم المصادق عليه', v_adj.customer_id::text, v_customer_name,
    'إلغاء تسوية مديونية العميل', coalesce(nullif(trim(p_reason),''),'بدون سبب'), v_adj.amount::text, '0', now());
  return jsonb_build_object('voided', true, 'idempotent', false, 'amount', v_adj.amount);
end;
$$;

revoke all on function public.void_customer_balance_adjustment(uuid,text) from public, anon;
grant execute on function public.void_customer_balance_adjustment(uuid,text) to authenticated;

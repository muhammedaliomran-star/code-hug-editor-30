-- Edit a historical paper-ledger entry atomically.
-- This data remains isolated from invoices, inventory, treasury and live reports.
create or replace function public.update_customer_legacy_paper_payment(
  p_payment_id uuid, p_paid_date date, p_amount numeric default 0,
  p_notes text default null, p_items jsonb default '[]'::jsonb
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_row public.customer_legacy_paper_payments;
  v_amount bigint; v_item jsonb; v_name text; v_acquired_date date;
  v_quantity numeric; v_purchase_unit bigint; v_sale_unit bigint;
  v_purchase_total bigint; v_sale_total bigint; v_profit bigint;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_paid_date is null then raise exception 'تاريخ التسجيل مطلوب'; end if;
  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' then raise exception 'بيانات المنتجات غير صحيحة'; end if;
  select * into v_row from public.customer_legacy_paper_payments
    where id = p_payment_id and user_id = auth.uid() for update;
  if not found then raise exception 'السداد غير موجود أو غير تابع للمستخدم الحالي'; end if;
  if coalesce(v_row.voided, false) then raise exception 'لا يمكن تعديل سداد ملغى'; end if;
  v_amount := round(coalesce(p_amount, 0) * 100)::bigint;
  if v_amount < 0 then raise exception 'مبلغ السداد لا يمكن أن يكون سالبًا'; end if;
  if v_amount = 0 and jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'أدخل مبلغ سداد أو أضف منتجًا واحدًا على الأقل'; end if;
  update public.customer_legacy_paper_payments set
    paid_date = p_paid_date, paper_month = date_trunc('month', p_paid_date)::date,
    amount = v_amount, notes = nullif(trim(p_notes), '') where id = v_row.id;
  delete from public.customer_legacy_paper_payment_items where payment_id = v_row.id and user_id = auth.uid();
  for v_item in select value from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_name := nullif(trim(v_item->>'product_name'), '');
    v_acquired_date := coalesce(nullif(v_item->>'acquired_date', '')::date, p_paid_date);
    v_quantity := coalesce(nullif(v_item->>'quantity', '')::numeric, 0);
    v_purchase_unit := round(coalesce(nullif(v_item->>'purchase_unit_amount', '')::numeric, 0) * 100)::bigint;
    v_sale_unit := round(coalesce(nullif(v_item->>'sale_unit_amount', '')::numeric, 0) * 100)::bigint;
    if v_name is null or v_quantity <= 0 or v_purchase_unit < 0 or v_sale_unit < 0 then raise exception 'بيانات المنتج غير مكتملة أو غير صحيحة'; end if;
    v_purchase_total := round(v_quantity * v_purchase_unit)::bigint; v_sale_total := round(v_quantity * v_sale_unit)::bigint; v_profit := v_sale_total - v_purchase_total;
    insert into public.customer_legacy_paper_payment_items (
      user_id, payment_id, product_name, acquired_date, quantity, purchase_unit_amount, sale_unit_amount, purchase_total, sale_total, profit_amount, profit_percentage
    ) values (
      auth.uid(), v_row.id, v_name, v_acquired_date, v_quantity, v_purchase_unit, v_sale_unit, v_purchase_total, v_sale_total, v_profit,
      case when v_sale_total > 0 then round((v_profit::numeric / v_sale_total) * 100, 2) else 0 end
    );
  end loop;
  return jsonb_build_object('id', v_row.id, 'paid_date', p_paid_date, 'amount_cents', v_amount);
end; $$;
revoke all on function public.update_customer_legacy_paper_payment(uuid, date, numeric, text, jsonb) from public, anon;
grant execute on function public.update_customer_legacy_paper_payment(uuid, date, numeric, text, jsonb) to authenticated;

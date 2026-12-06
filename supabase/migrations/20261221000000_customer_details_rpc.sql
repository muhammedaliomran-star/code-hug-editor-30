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
  where id = p_customer_id
    and user_id = auth.uid();

  if not found then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  return jsonb_build_object(
    'customer', to_jsonb(v_customer),
    'invoices', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.created_at desc)
      from public.invoices i
      where i.customer_id = v_customer.id
        and i.user_id = auth.uid()
    ), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.paid_at desc)
      from public.payments p
      join public.invoices i on i.id = p.invoice_id
      where i.customer_id = v_customer.id
        and i.user_id = auth.uid()
        and p.user_id = auth.uid()
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_customer_account_details(uuid) from public, anon;
grant execute on function public.get_customer_account_details(uuid) to authenticated;

-- Public paper ledger: expose only customer-facing totals and safe item amounts.
create or replace function public.get_public_paper_ledger_share_v4(
  p_token uuid,
  p_pin text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.paper_ledger_share_tokens;
  v_customer public.customers;
  v_settings public.shop_settings;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
  v_total_debt numeric := 0;
  v_total_paid numeric := 0;
begin
  select * into v_share
  from public.paper_ledger_share_tokens
  where token = p_token
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (max_views is null or view_count < max_views)
  for update;

  if not found then return null; end if;

  if v_share.pin_hash is not null
     and encode(digest(coalesce(v_pin, ''), 'sha256'), 'hex') <> v_share.pin_hash then
    return jsonb_build_object('requires_pin', true);
  end if;

  update public.paper_ledger_share_tokens
  set view_count = view_count + 1, last_viewed_at = now()
  where token = p_token
  returning * into v_share;

  insert into public.paper_ledger_share_access_logs(token, user_id, customer_id, user_agent)
  values (v_share.token, v_share.user_id, v_share.customer_id, nullif(left(trim(p_user_agent), 500), ''));

  select * into v_customer
  from public.customers
  where id = v_share.customer_id and user_id = v_share.user_id;
  if not found then return null; end if;

  select * into v_settings from public.shop_settings where user_id = v_share.user_id limit 1;

  select coalesce(sum(i.sale_total)::numeric / 100, 0)
    into v_total_debt
  from public.customer_legacy_paper_payment_items i
  join public.customer_legacy_paper_payments p on p.id = i.payment_id
  where p.customer_id = v_customer.id
    and p.user_id = v_share.user_id
    and p.voided_at is null;

  select coalesce(sum(p.amount)::numeric / 100, 0)
    into v_total_paid
  from public.customer_legacy_paper_payments p
  where p.customer_id = v_customer.id
    and p.user_id = v_share.user_id
    and p.voided_at is null
    and p.amount > 0;

  return jsonb_build_object(
    'customer', jsonb_build_object('name', v_customer.name, 'customer_code', v_customer.customer_code),
    'shop', jsonb_build_object('name', coalesce(v_settings.shop_name, 'سِجلّي'), 'logo_url', v_settings.logo_url, 'currency', coalesce(v_settings.currency, 'ج.م')),
    'share', jsonb_build_object('expires_at', v_share.expires_at, 'view_count', v_share.view_count, 'max_views', v_share.max_views),
    'summary', jsonb_build_object('total_debt', round(v_total_debt, 2), 'total_paid', round(v_total_paid, 2)),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'paid_date', p.paid_date, 'amount', round((p.amount::numeric / 100), 2), 'notes', p.notes) order by p.paid_date desc, p.created_at desc)
      from public.customer_legacy_paper_payments p
      where p.customer_id = v_customer.id and p.user_id = v_share.user_id and p.voided_at is null and p.amount > 0
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'payment_id', i.payment_id, 'product_name', i.product_name, 'acquired_date', p.paid_date, 'quantity', i.quantity, 'sale_total', round((i.sale_total::numeric / 100), 2)) order by p.paid_date desc, i.created_at desc)
      from public.customer_legacy_paper_payment_items i
      join public.customer_legacy_paper_payments p on p.id = i.payment_id
      where p.customer_id = v_customer.id and p.user_id = v_share.user_id and p.voided_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_public_paper_ledger_share_v4(uuid, text, text) from public;
grant execute on function public.get_public_paper_ledger_share_v4(uuid, text, text) to anon, authenticated;
notify pgrst, 'reload schema';

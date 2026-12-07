create table if not exists public.paper_ledger_share_access_logs (
  id uuid primary key default gen_random_uuid(),
  token uuid not null references public.paper_ledger_share_tokens(token) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  accessed_at timestamptz not null default now(),
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists paper_ledger_share_access_logs_customer_idx
  on public.paper_ledger_share_access_logs(customer_id, accessed_at desc);

alter table public.paper_ledger_share_access_logs enable row level security;
revoke all on public.paper_ledger_share_access_logs from anon, authenticated;

drop function if exists public.get_public_paper_ledger_share(uuid, text);

create or replace function public.get_public_paper_ledger_share(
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
begin
  select * into v_share
  from public.paper_ledger_share_tokens
  where token = p_token
    and revoked_at is null
    and expires_at > now()
    and (max_views is null or view_count < max_views);

  if not found then return null; end if;

  if v_share.pin_hash is not null
     and encode(digest(coalesce(p_pin, ''), 'sha256'), 'hex') <> v_share.pin_hash then
    return jsonb_build_object('requires_pin', true);
  end if;

  update public.paper_ledger_share_tokens
  set view_count = view_count + 1, last_viewed_at = now()
  where token = p_token
  returning * into v_share;

  insert into public.paper_ledger_share_access_logs(
    token, user_id, customer_id, user_agent
  ) values (
    v_share.token, v_share.user_id, v_share.customer_id,
    nullif(left(trim(p_user_agent), 500), '')
  );

  select * into v_customer
  from public.customers
  where id = v_share.customer_id and user_id = v_share.user_id;

  if not found then return null; end if;

  select * into v_settings
  from public.shop_settings
  where user_id = v_share.user_id
  limit 1;

  return jsonb_build_object(
    'customer', jsonb_build_object('name', v_customer.name, 'customer_code', v_customer.customer_code),
    'shop', jsonb_build_object('name', coalesce(v_settings.shop_name, 'سِجلّي'), 'logo_url', v_settings.logo_url, 'phone', v_settings.phone, 'currency', coalesce(v_settings.currency, 'ج.م')),
    'share', jsonb_build_object('expires_at', v_share.expires_at, 'view_count', v_share.view_count, 'max_views', v_share.max_views),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'paid_date', p.paid_date, 'amount', p.amount, 'notes', p.notes) order by p.paid_date desc) from public.customer_legacy_paper_payments p where p.customer_id = v_customer.id and p.user_id = v_share.user_id and p.voided_at is null), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('product_name', i.product_name, 'acquired_date', p.paid_date, 'quantity', i.quantity, 'sale_total', i.sale_total) order by p.paid_date desc) from public.customer_legacy_paper_payment_items i join public.customer_legacy_paper_payments p on p.id = i.payment_id where p.customer_id = v_customer.id and p.user_id = v_share.user_id and p.voided_at is null), '[]'::jsonb)
  );
end;
$$;

create or replace function public.get_paper_ledger_share_access_log(
  p_customer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and user_id = auth.uid()) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', l.id,
      'accessed_at', l.accessed_at,
      'user_agent', l.user_agent
    ) order by l.accessed_at desc)
    from (
      select * from public.paper_ledger_share_access_logs
      where customer_id = p_customer_id and user_id = auth.uid()
      order by accessed_at desc limit 20
    ) l
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.get_public_paper_ledger_share(uuid, text, text) from public;
grant execute on function public.get_public_paper_ledger_share(uuid, text, text) to anon, authenticated;
revoke all on function public.get_paper_ledger_share_access_log(uuid) from public, anon;
grant execute on function public.get_paper_ledger_share_access_log(uuid) to authenticated;

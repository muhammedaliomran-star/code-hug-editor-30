-- Foundation for paper-ledger customer sharing.
-- Public responses intentionally expose products/payments only; never profit or purchase data.

create extension if not exists pgcrypto;

create table if not exists public.paper_ledger_share_tokens (
  token uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  expires_at timestamptz,
  max_views integer check (max_views is null or max_views > 0),
  view_count integer not null default 0 check (view_count >= 0),
  pin_hash text,
  revoked_at timestamptz,
  last_viewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists paper_ledger_share_tokens_customer_idx
  on public.paper_ledger_share_tokens(customer_id, user_id, created_at desc);

alter table public.paper_ledger_share_tokens enable row level security;
revoke all on public.paper_ledger_share_tokens from anon, authenticated;

create table if not exists public.paper_ledger_share_access_logs (
  id uuid primary key default gen_random_uuid(),
  token uuid not null references public.paper_ledger_share_tokens(token) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  accessed_at timestamptz not null default now(),
  user_agent text
);

create index if not exists paper_ledger_share_access_logs_token_idx
  on public.paper_ledger_share_access_logs(token, accessed_at desc);

alter table public.paper_ledger_share_access_logs enable row level security;
revoke all on public.paper_ledger_share_access_logs from anon, authenticated;

create or replace function public.create_paper_ledger_share_token_v4(
  p_customer_id uuid,
  p_expires_at timestamptz default null,
  p_max_views integer default null,
  p_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token public.paper_ledger_share_tokens;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  if not exists (
    select 1
    from public.customers
    where id = p_customer_id
      and user_id = auth.uid()
  ) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'تاريخ انتهاء الرابط يجب أن يكون في المستقبل';
  end if;

  if p_max_views is not null and p_max_views <= 0 then
    raise exception 'الحد الأقصى للفتح يجب أن يكون أكبر من صفر';
  end if;

  if v_pin is not null and (length(v_pin) < 4 or v_pin !~ '^[0-9]+$') then
    raise exception 'رمز PIN يجب أن يكون أرقامًا من 4 خانات على الأقل';
  end if;

  insert into public.paper_ledger_share_tokens (
    user_id,
    customer_id,
    expires_at,
    max_views,
    pin_hash
  )
  values (
    auth.uid(),
    p_customer_id,
    p_expires_at,
    p_max_views,
    case
      when v_pin is null then null
      else encode(digest(v_pin, 'sha256'), 'hex')
    end
  )
  returning * into v_token;

  return jsonb_build_object(
    'token', v_token.token,
    'expires_at', v_token.expires_at,
    'max_views', v_token.max_views,
    'view_count', v_token.view_count,
    'created_at', v_token.created_at,
    'has_pin', v_token.pin_hash is not null
  );
end;
$$;

create or replace function public.revoke_paper_ledger_share_token_v4(
  p_token uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  update public.paper_ledger_share_tokens
  set revoked_at = now()
  where token = p_token
    and user_id = auth.uid()
    and revoked_at is null;
end;
$$;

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
begin
  select * into v_share
  from public.paper_ledger_share_tokens
  where token = p_token
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (max_views is null or view_count < max_views)
  for update;

  if not found then
    return null;
  end if;

  if v_share.pin_hash is not null
     and encode(digest(coalesce(v_pin, ''), 'sha256'), 'hex') <> v_share.pin_hash then
    return jsonb_build_object('requires_pin', true);
  end if;

  update public.paper_ledger_share_tokens
  set view_count = view_count + 1,
      last_viewed_at = now()
  where token = p_token
  returning * into v_share;

  insert into public.paper_ledger_share_access_logs (
    token,
    user_id,
    customer_id,
    user_agent
  )
  values (
    v_share.token,
    v_share.user_id,
    v_share.customer_id,
    nullif(left(trim(p_user_agent), 500), '')
  );

  select * into v_customer
  from public.customers
  where id = v_share.customer_id
    and user_id = v_share.user_id;

  if not found then
    return null;
  end if;

  select * into v_settings
  from public.shop_settings
  where user_id = v_share.user_id
  limit 1;

  return jsonb_build_object(
    'customer', jsonb_build_object(
      'name', v_customer.name,
      'customer_code', v_customer.customer_code
    ),
    'shop', jsonb_build_object(
      'name', coalesce(v_settings.shop_name, 'سِجلّي'),
      'logo_url', v_settings.logo_url,
      'phone', v_settings.phone,
      'currency', coalesce(v_settings.currency, 'ج.م')
    ),
    'share', jsonb_build_object(
      'expires_at', v_share.expires_at,
      'view_count', v_share.view_count,
      'max_views', v_share.max_views
    ),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'paid_date', p.paid_date,
        'amount', p.amount,
        'notes', p.notes
      ) order by p.paid_date desc)
      from public.customer_legacy_paper_payments p
      where p.customer_id = v_customer.id
        and p.user_id = v_share.user_id
        and p.voided_at is null
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_name', i.product_name,
        'acquired_date', p.paid_date,
        'quantity', i.quantity
      ) order by p.paid_date desc, i.created_at desc)
      from public.customer_legacy_paper_payment_items i
      join public.customer_legacy_paper_payments p
        on p.id = i.payment_id
      where p.customer_id = v_customer.id
        and p.user_id = v_share.user_id
        and p.voided_at is null
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.create_paper_ledger_share_token_v4(uuid, timestamptz, integer, text) from public, anon;
grant execute on function public.create_paper_ledger_share_token_v4(uuid, timestamptz, integer, text) to authenticated;

revoke all on function public.revoke_paper_ledger_share_token_v4(uuid) from public, anon;
grant execute on function public.revoke_paper_ledger_share_token_v4(uuid) to authenticated;

revoke all on function public.get_public_paper_ledger_share_v4(uuid, text, text) from public;
grant execute on function public.get_public_paper_ledger_share_v4(uuid, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

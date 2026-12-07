alter table public.paper_ledger_share_tokens
  add column if not exists label text,
  add column if not exists is_paused boolean not null default false,
  add column if not exists is_default boolean not null default false,
  add column if not exists show_payments boolean not null default true,
  add column if not exists show_products boolean not null default true;

update public.paper_ledger_share_tokens
set is_default = false;

update public.paper_ledger_share_tokens t
set is_default = true
where t.token in (
  select distinct on (customer_id) token
  from public.paper_ledger_share_tokens
  order by customer_id, created_at desc
);

create unique index if not exists paper_ledger_share_tokens_one_default_idx
  on public.paper_ledger_share_tokens(customer_id)
  where is_default = true and revoked_at is null;

create table if not exists public.paper_ledger_share_token_events (
  id uuid primary key default gen_random_uuid(),
  token uuid not null references public.paper_ledger_share_tokens(token) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  event_type text not null check (event_type in ('created', 'updated', 'paused', 'resumed', 'revoked', 'default_changed')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists paper_ledger_share_token_events_customer_idx
  on public.paper_ledger_share_token_events(customer_id, created_at desc);

alter table public.paper_ledger_share_token_events enable row level security;
revoke all on public.paper_ledger_share_token_events from anon, authenticated;

create or replace function public.create_paper_ledger_share_token_v2(
  p_customer_id uuid,
  p_expires_at timestamptz,
  p_max_views integer default null,
  p_pin text default null,
  p_label text default null,
  p_show_payments boolean default true,
  p_show_products boolean default true,
  p_is_default boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token public.paper_ledger_share_tokens;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
  v_label text := nullif(left(trim(coalesce(p_label, '')), 80), '');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and user_id = auth.uid()) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'تاريخ انتهاء الرابط يجب أن يكون في المستقبل';
  end if;
  if p_max_views is not null and p_max_views <= 0 then
    raise exception 'الحد الأقصى للمشاهدات يجب أن يكون أكبر من صفر';
  end if;
  if v_pin is not null and length(v_pin) < 4 then
    raise exception 'رمز PIN يجب أن يكون 4 أرقام على الأقل';
  end if;

  if p_is_default then
    update public.paper_ledger_share_tokens
    set is_default = false
    where customer_id = p_customer_id and user_id = auth.uid() and revoked_at is null;
  end if;

  insert into public.paper_ledger_share_tokens(
    user_id, customer_id, expires_at, max_views, view_count, pin_hash,
    label, is_paused, is_default, show_payments, show_products
  ) values (
    auth.uid(), p_customer_id, p_expires_at, p_max_views, 0,
    case when v_pin is null then null else encode(digest(v_pin, 'sha256'), 'hex') end,
    coalesce(v_label, 'رابط الدفتر الورقي'), false, p_is_default,
    coalesce(p_show_payments, true), coalesce(p_show_products, true)
  ) returning * into v_token;

  insert into public.paper_ledger_share_token_events(token, user_id, customer_id, event_type, metadata)
  values (v_token.token, auth.uid(), p_customer_id, 'created', jsonb_build_object('label', v_token.label));

  return jsonb_build_object(
    'token', v_token.token, 'created_at', v_token.created_at, 'expires_at', v_token.expires_at,
    'max_views', v_token.max_views, 'view_count', v_token.view_count, 'label', v_token.label,
    'is_paused', v_token.is_paused, 'is_default', v_token.is_default,
    'show_payments', v_token.show_payments, 'show_products', v_token.show_products,
    'has_pin', v_token.pin_hash is not null
  );
end;
$$;

create or replace function public.get_paper_ledger_share_tokens(p_customer_id uuid)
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
      'token', token, 'created_at', created_at, 'expires_at', expires_at,
      'max_views', max_views, 'view_count', view_count, 'label', label,
      'is_paused', is_paused, 'is_default', is_default,
      'show_payments', show_payments, 'show_products', show_products,
      'has_pin', pin_hash is not null, 'revoked_at', revoked_at
    ) order by is_default desc, created_at desc)
    from public.paper_ledger_share_tokens
    where customer_id = p_customer_id and user_id = auth.uid()
  ), '[]'::jsonb);
end;
$$;

create or replace function public.update_paper_ledger_share_token_v2(
  p_token uuid,
  p_expires_at timestamptz,
  p_max_views integer,
  p_pin text default null,
  p_label text default null,
  p_is_paused boolean default false,
  p_is_default boolean default false,
  p_show_payments boolean default true,
  p_show_products boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.paper_ledger_share_tokens;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_expires_at is null or p_expires_at <= now() then raise exception 'تاريخ انتهاء الرابط يجب أن يكون في المستقبل'; end if;
  if p_max_views is not null and p_max_views <= 0 then raise exception 'الحد الأقصى للمشاهدات يجب أن يكون أكبر من صفر'; end if;
  if v_pin is not null and length(v_pin) < 4 then raise exception 'رمز PIN يجب أن يكون 4 أرقام على الأقل'; end if;

  select * into v_share from public.paper_ledger_share_tokens
  where token = p_token and user_id = auth.uid() and revoked_at is null
  for update;
  if not found then raise exception 'الرابط غير موجود أو غير تابع للمستخدم الحالي'; end if;

  if p_is_default then
    update public.paper_ledger_share_tokens set is_default = false
    where customer_id = v_share.customer_id and user_id = auth.uid() and revoked_at is null and token <> p_token;
  end if;

  update public.paper_ledger_share_tokens
  set expires_at = p_expires_at,
      max_views = p_max_views,
      pin_hash = case when v_pin is null then pin_hash else encode(digest(v_pin, 'sha256'), 'hex') end,
      label = coalesce(nullif(left(trim(coalesce(p_label, '')), 80), ''), label),
      is_paused = coalesce(p_is_paused, false),
      is_default = p_is_default,
      show_payments = coalesce(p_show_payments, true),
      show_products = coalesce(p_show_products, true)
  where token = p_token
  returning * into v_share;

  insert into public.paper_ledger_share_token_events(token, user_id, customer_id, event_type, metadata)
  values (
    v_share.token, auth.uid(), v_share.customer_id,
    case when v_share.is_paused then 'paused' else 'updated' end,
    jsonb_build_object('label', v_share.label, 'is_default', v_share.is_default)
  );

  return jsonb_build_object(
    'token', v_share.token, 'created_at', v_share.created_at, 'expires_at', v_share.expires_at,
    'max_views', v_share.max_views, 'view_count', v_share.view_count, 'label', v_share.label,
    'is_paused', v_share.is_paused, 'is_default', v_share.is_default,
    'show_payments', v_share.show_payments, 'show_products', v_share.show_products,
    'has_pin', v_share.pin_hash is not null
  );
end;
$$;

create or replace function public.revoke_paper_ledger_share_token(p_token uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_share public.paper_ledger_share_tokens;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  update public.paper_ledger_share_tokens set revoked_at = now(), is_default = false
  where token = p_token and user_id = auth.uid() and revoked_at is null
  returning * into v_share;
  if found then
    insert into public.paper_ledger_share_token_events(token, user_id, customer_id, event_type)
    values (v_share.token, auth.uid(), v_share.customer_id, 'revoked');
  end if;
end;
$$;

create or replace function public.get_paper_ledger_share_token_events(p_customer_id uuid)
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
    select jsonb_agg(jsonb_build_object('id', e.id, 'token', e.token, 'event_type', e.event_type, 'metadata', e.metadata, 'created_at', e.created_at) order by e.created_at desc)
    from public.paper_ledger_share_token_events e
    where e.customer_id = p_customer_id and e.user_id = auth.uid()
    limit 50
  ), '[]'::jsonb);
end;
$$;

drop function if exists public.get_public_paper_ledger_share(uuid, text, text);

create or replace function public.get_public_paper_ledger_share(
  p_token uuid,
  p_pin text default null,
  p_user_agent text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_share public.paper_ledger_share_tokens; v_customer public.customers; v_settings public.shop_settings;
begin
  select * into v_share from public.paper_ledger_share_tokens
  where token = p_token and revoked_at is null and is_paused = false and expires_at > now()
    and (max_views is null or view_count < max_views);
  if not found then return null; end if;
  if v_share.pin_hash is not null and encode(digest(coalesce(p_pin, ''), 'sha256'), 'hex') <> v_share.pin_hash then
    return jsonb_build_object('requires_pin', true);
  end if;

  update public.paper_ledger_share_tokens set view_count = view_count + 1, last_viewed_at = now()
  where token = p_token returning * into v_share;

  insert into public.paper_ledger_share_access_logs(token, user_id, customer_id, user_agent)
  values (v_share.token, v_share.user_id, v_share.customer_id, nullif(left(trim(p_user_agent), 500), ''));

  select * into v_customer from public.customers where id = v_share.customer_id and user_id = v_share.user_id;
  if not found then return null; end if;
  select * into v_settings from public.shop_settings where user_id = v_share.user_id limit 1;

  return jsonb_build_object(
    'customer', jsonb_build_object('name', v_customer.name, 'customer_code', v_customer.customer_code),
    'shop', jsonb_build_object('name', coalesce(v_settings.shop_name, 'سِجلّي'), 'logo_url', v_settings.logo_url, 'phone', v_settings.phone, 'currency', coalesce(v_settings.currency, 'ج.م')),
    'share', jsonb_build_object('label', v_share.label, 'expires_at', v_share.expires_at, 'view_count', v_share.view_count, 'max_views', v_share.max_views, 'show_payments', v_share.show_payments, 'show_products', v_share.show_products),
    'payments', case when v_share.show_payments then coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'paid_date', p.paid_date, 'amount', p.amount, 'notes', p.notes) order by p.paid_date desc) from public.customer_legacy_paper_payments p where p.customer_id = v_customer.id and p.user_id = v_share.user_id and coalesce(p.voided, false) = false), '[]'::jsonb) else '[]'::jsonb end,
    'products', case when v_share.show_products then coalesce((select jsonb_agg(jsonb_build_object('product_name', i.product_name, 'acquired_date', i.acquired_date, 'quantity', i.quantity, 'sale_total', i.sale_total) order by i.acquired_date desc) from public.customer_legacy_paper_payment_items i join public.customer_legacy_paper_payments p on p.id = i.payment_id where p.customer_id = v_customer.id and p.user_id = v_share.user_id and coalesce(p.voided, false) = false), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

revoke all on function public.create_paper_ledger_share_token_v2(uuid, timestamptz, integer, text, text, boolean, boolean, boolean) from public, anon;
grant execute on function public.create_paper_ledger_share_token_v2(uuid, timestamptz, integer, text, text, boolean, boolean, boolean) to authenticated;
revoke all on function public.get_paper_ledger_share_tokens(uuid) from public, anon;
grant execute on function public.get_paper_ledger_share_tokens(uuid) to authenticated;
revoke all on function public.update_paper_ledger_share_token_v2(uuid, timestamptz, integer, text, text, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_paper_ledger_share_token_v2(uuid, timestamptz, integer, text, text, boolean, boolean, boolean, boolean) to authenticated;
revoke all on function public.revoke_paper_ledger_share_token(uuid) from public, anon;
grant execute on function public.revoke_paper_ledger_share_token(uuid) to authenticated;
revoke all on function public.get_paper_ledger_share_token_events(uuid) from public, anon;
grant execute on function public.get_paper_ledger_share_token_events(uuid) to authenticated;
revoke all on function public.get_public_paper_ledger_share(uuid, text, text) from public;
grant execute on function public.get_public_paper_ledger_share(uuid, text, text) to anon, authenticated;

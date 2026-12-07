alter table public.paper_ledger_share_tokens
  add column if not exists max_views integer,
  add column if not exists view_count integer not null default 0,
  add column if not exists last_viewed_at timestamptz;

alter table public.paper_ledger_share_tokens
  drop constraint if exists paper_ledger_share_tokens_max_views_check;

alter table public.paper_ledger_share_tokens
  add constraint paper_ledger_share_tokens_max_views_check
  check (max_views is null or max_views > 0);

alter table public.paper_ledger_share_tokens
  drop constraint if exists paper_ledger_share_tokens_view_count_check;

alter table public.paper_ledger_share_tokens
  add constraint paper_ledger_share_tokens_view_count_check
  check (view_count >= 0);

drop function if exists public.create_paper_ledger_share_token(uuid, timestamptz);

create or replace function public.create_paper_ledger_share_token(
  p_customer_id uuid,
  p_expires_at timestamptz default (now() + interval '30 days'),
  p_max_views integer default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_token uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and user_id = auth.uid()) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;
  if p_max_views is not null and p_max_views <= 0 then
    raise exception 'الحد الأقصى للمشاهدات يجب أن يكون أكبر من صفر';
  end if;
  update public.paper_ledger_share_tokens set revoked_at = now()
    where customer_id = p_customer_id and user_id = auth.uid() and revoked_at is null;
  insert into public.paper_ledger_share_tokens(user_id, customer_id, expires_at, max_views, view_count)
    values (
      auth.uid(),
      p_customer_id,
      greatest(coalesce(p_expires_at, now() + interval '30 days'), now() + interval '1 hour'),
      p_max_views,
      0
    )
    returning token into v_token;
  return v_token;
end; $$;

create or replace function public.get_paper_ledger_share_settings(p_customer_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_share public.paper_ledger_share_tokens;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and user_id = auth.uid()) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;
  select * into v_share
  from public.paper_ledger_share_tokens
  where customer_id = p_customer_id and user_id = auth.uid() and revoked_at is null
  order by created_at desc
  limit 1;
  if not found then return null; end if;
  return jsonb_build_object(
    'token', v_share.token,
    'expires_at', v_share.expires_at,
    'max_views', v_share.max_views,
    'view_count', v_share.view_count,
    'last_viewed_at', v_share.last_viewed_at,
    'active', v_share.expires_at > now() and (v_share.max_views is null or v_share.view_count < v_share.max_views)
  );
end; $$;

create or replace function public.update_paper_ledger_share_settings(
  p_customer_id uuid,
  p_expires_at timestamptz,
  p_max_views integer
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_share public.paper_ledger_share_tokens;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and user_id = auth.uid()) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;
  if p_max_views is not null and p_max_views <= 0 then
    raise exception 'الحد الأقصى للمشاهدات يجب أن يكون أكبر من صفر';
  end if;
  update public.paper_ledger_share_tokens
  set expires_at = greatest(p_expires_at, now() + interval '1 hour'), max_views = p_max_views
  where customer_id = p_customer_id and user_id = auth.uid() and revoked_at is null
  returning * into v_share;
  if not found then raise exception 'لا يوجد رابط مشاركة فعال لهذا العميل'; end if;
  return jsonb_build_object(
    'token', v_share.token,
    'expires_at', v_share.expires_at,
    'max_views', v_share.max_views,
    'view_count', v_share.view_count,
    'last_viewed_at', v_share.last_viewed_at,
    'active', v_share.expires_at > now() and (v_share.max_views is null or v_share.view_count < v_share.max_views)
  );
end; $$;

create or replace function public.get_public_paper_ledger_share(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_share public.paper_ledger_share_tokens; v_customer public.customers; v_settings public.shop_settings;
begin
  update public.paper_ledger_share_tokens
  set view_count = view_count + 1, last_viewed_at = now()
  where token = p_token
    and revoked_at is null
    and expires_at > now()
    and (max_views is null or view_count < max_views)
  returning * into v_share;
  if not found then return null; end if;
  select * into v_customer from public.customers where id = v_share.customer_id and user_id = v_share.user_id;
  if not found then return null; end if;
  select * into v_settings from public.shop_settings where user_id = v_share.user_id limit 1;
  return jsonb_build_object(
    'customer', jsonb_build_object('name', v_customer.name, 'customer_code', v_customer.customer_code),
    'shop', jsonb_build_object('name', coalesce(v_settings.shop_name, 'سِجلّي'), 'logo_url', v_settings.logo_url, 'phone', v_settings.phone, 'currency', coalesce(v_settings.currency, 'ج.م')),
    'share', jsonb_build_object('expires_at', v_share.expires_at, 'view_count', v_share.view_count, 'max_views', v_share.max_views),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'paid_date', p.paid_date, 'amount', p.amount, 'notes', p.notes) order by p.paid_date desc) from public.customer_legacy_paper_payments p where p.customer_id = v_customer.id and p.user_id = v_share.user_id and coalesce(p.voided, false) = false), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('product_name', i.product_name, 'acquired_date', i.acquired_date, 'quantity', i.quantity, 'sale_total', i.sale_total) order by i.acquired_date desc) from public.customer_legacy_paper_payment_items i join public.customer_legacy_paper_payments p on p.id = i.payment_id where p.customer_id = v_customer.id and p.user_id = v_share.user_id and coalesce(p.voided, false) = false), '[]'::jsonb)
  );
end; $$;

revoke all on function public.create_paper_ledger_share_token(uuid, timestamptz, integer) from public, anon;
grant execute on function public.create_paper_ledger_share_token(uuid, timestamptz, integer) to authenticated;
revoke all on function public.get_paper_ledger_share_settings(uuid) from public, anon;
grant execute on function public.get_paper_ledger_share_settings(uuid) to authenticated;
revoke all on function public.update_paper_ledger_share_settings(uuid, timestamptz, integer) from public, anon;
grant execute on function public.update_paper_ledger_share_settings(uuid, timestamptz, integer) to authenticated;
revoke all on function public.get_public_paper_ledger_share(uuid) from public;
grant execute on function public.get_public_paper_ledger_share(uuid) to anon, authenticated;

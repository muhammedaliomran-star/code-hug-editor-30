create table if not exists public.paper_ledger_share_tokens (
  token uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists paper_ledger_share_tokens_customer_idx
  on public.paper_ledger_share_tokens(customer_id, user_id);

alter table public.paper_ledger_share_tokens enable row level security;
revoke all on public.paper_ledger_share_tokens from anon, authenticated;

create or replace function public.create_paper_ledger_share_token(
  p_customer_id uuid,
  p_expires_at timestamptz default (now() + interval '30 days')
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_token uuid;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not exists (select 1 from public.customers where id = p_customer_id and user_id = auth.uid()) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;
  update public.paper_ledger_share_tokens set revoked_at = now()
    where customer_id = p_customer_id and user_id = auth.uid() and revoked_at is null;
  insert into public.paper_ledger_share_tokens(user_id, customer_id, expires_at)
    values (auth.uid(), p_customer_id, greatest(coalesce(p_expires_at, now() + interval '30 days'), now() + interval '1 day'))
    returning token into v_token;
  return v_token;
end; $$;

create or replace function public.revoke_paper_ledger_share_tokens(p_customer_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  update public.paper_ledger_share_tokens set revoked_at = now()
    where customer_id = p_customer_id and user_id = auth.uid() and revoked_at is null;
end; $$;

create or replace function public.get_public_paper_ledger_share(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_share public.paper_ledger_share_tokens; v_customer public.customers; v_settings public.shop_settings;
begin
  select * into v_share from public.paper_ledger_share_tokens where token = p_token and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_customer from public.customers where id = v_share.customer_id and user_id = v_share.user_id;
  if not found then return null; end if;
  select * into v_settings from public.shop_settings where user_id = v_share.user_id limit 1;
  return jsonb_build_object(
    'customer', jsonb_build_object('name', v_customer.name, 'customer_code', v_customer.customer_code),
    'shop', jsonb_build_object('name', coalesce(v_settings.shop_name, 'سِجلّي'), 'logo_url', v_settings.logo_url, 'phone', v_settings.phone, 'currency', coalesce(v_settings.currency, 'ج.م')),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'paid_date', p.paid_date, 'amount', p.amount, 'notes', p.notes) order by p.paid_date desc) from public.customer_legacy_paper_payments p where p.customer_id = v_customer.id and p.user_id = v_share.user_id and coalesce(p.voided, false) = false), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object('product_name', i.product_name, 'acquired_date', i.acquired_date, 'quantity', i.quantity, 'sale_total', i.sale_total) order by i.acquired_date desc) from public.customer_legacy_paper_payment_items i join public.customer_legacy_paper_payments p on p.id = i.payment_id where p.customer_id = v_customer.id and p.user_id = v_share.user_id and coalesce(p.voided, false) = false), '[]'::jsonb)
  );
end; $$;

revoke all on function public.create_paper_ledger_share_token(uuid, timestamptz) from public, anon;
grant execute on function public.create_paper_ledger_share_token(uuid, timestamptz) to authenticated;
revoke all on function public.revoke_paper_ledger_share_tokens(uuid) from public, anon;
grant execute on function public.revoke_paper_ledger_share_tokens(uuid) to authenticated;
revoke all on function public.get_public_paper_ledger_share(uuid) from public;
grant execute on function public.get_public_paper_ledger_share(uuid) to anon, authenticated;

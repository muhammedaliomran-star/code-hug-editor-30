-- Clean V3 API for paper-ledger sharing.
-- It intentionally keeps the existing tables and data while isolating the new UI from legacy RPC names.

create or replace function public.create_paper_ledger_share_v3(
  p_customer_id uuid,
  p_expires_at timestamptz,
  p_max_views integer default null,
  p_pin text default null,
  p_label text default 'رابط الدفتر الورقي',
  p_show_payments boolean default true,
  p_show_products boolean default true,
  p_is_default boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.create_paper_ledger_share_token_v2(
    p_customer_id,
    p_expires_at,
    p_max_views,
    p_pin,
    p_label,
    p_show_payments,
    p_show_products,
    p_is_default
  );
end;
$$;

create or replace function public.update_paper_ledger_share_v3(
  p_token uuid,
  p_expires_at timestamptz,
  p_max_views integer,
  p_pin text default null,
  p_label text default null,
  p_is_paused boolean default false,
  p_is_default boolean default true,
  p_show_payments boolean default true,
  p_show_products boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.update_paper_ledger_share_token_v2(
    p_token,
    p_expires_at,
    p_max_views,
    p_pin,
    p_label,
    p_is_paused,
    p_is_default,
    p_show_payments,
    p_show_products
  );
end;
$$;

create or replace function public.get_paper_ledger_share_links_v3(
  p_customer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.get_paper_ledger_share_tokens(p_customer_id);
end;
$$;

create or replace function public.revoke_paper_ledger_share_v3(
  p_token uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.revoke_paper_ledger_share_token(p_token);
end;
$$;

create or replace function public.get_public_paper_ledger_share_v3(
  p_token uuid,
  p_pin text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.get_public_paper_ledger_share(p_token, p_pin, p_user_agent);
end;
$$;

revoke all on function public.create_paper_ledger_share_v3(uuid, timestamptz, integer, text, text, boolean, boolean, boolean) from public, anon;
grant execute on function public.create_paper_ledger_share_v3(uuid, timestamptz, integer, text, text, boolean, boolean, boolean) to authenticated;

revoke all on function public.update_paper_ledger_share_v3(uuid, timestamptz, integer, text, text, boolean, boolean, boolean, boolean) from public, anon;
grant execute on function public.update_paper_ledger_share_v3(uuid, timestamptz, integer, text, text, boolean, boolean, boolean, boolean) to authenticated;

revoke all on function public.get_paper_ledger_share_links_v3(uuid) from public, anon;
grant execute on function public.get_paper_ledger_share_links_v3(uuid) to authenticated;

revoke all on function public.revoke_paper_ledger_share_v3(uuid) from public, anon;
grant execute on function public.revoke_paper_ledger_share_v3(uuid) to authenticated;

revoke all on function public.get_public_paper_ledger_share_v3(uuid, text, text) from public;
grant execute on function public.get_public_paper_ledger_share_v3(uuid, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

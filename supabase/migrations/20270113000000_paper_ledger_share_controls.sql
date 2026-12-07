-- Step 2 support: read the latest active share link for the authenticated owner.
-- The public endpoint remains separate and does not expose financial profit data.

create or replace function public.get_paper_ledger_share_token_v4(
  p_customer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.paper_ledger_share_tokens;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_share
  from public.paper_ledger_share_tokens
  where customer_id = p_customer_id
    and user_id = auth.uid()
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (max_views is null or view_count < max_views)
  order by created_at desc
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'token', v_share.token,
    'expires_at', v_share.expires_at,
    'max_views', v_share.max_views,
    'view_count', v_share.view_count,
    'created_at', v_share.created_at,
    'has_pin', v_share.pin_hash is not null
  );
end;
$$;

revoke all on function public.get_paper_ledger_share_token_v4(uuid) from public, anon;
grant execute on function public.get_paper_ledger_share_token_v4(uuid) to authenticated;

notify pgrst, 'reload schema';

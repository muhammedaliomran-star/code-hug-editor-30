-- Allow changing link settings without clearing an existing PIN.

create or replace function public.update_paper_ledger_share_token_v4(
  p_token uuid,
  p_expires_at timestamptz default null,
  p_max_views integer default null,
  p_pin text default null,
  p_keep_pin boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.paper_ledger_share_tokens;
  v_pin text := nullif(trim(coalesce(p_pin, '')), '');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'تاريخ انتهاء الرابط يجب أن يكون في المستقبل'; end if;
  if p_max_views is not null and p_max_views <= 0 then raise exception 'الحد الأقصى للفتح يجب أن يكون أكبر من صفر'; end if;
  if v_pin is not null and (length(v_pin) < 4 or v_pin !~ '^[0-9]+$') then raise exception 'رمز PIN يجب أن يكون أرقامًا من 4 خانات على الأقل'; end if;

  update public.paper_ledger_share_tokens
  set expires_at = p_expires_at,
      max_views = p_max_views,
      pin_hash = case
        when p_keep_pin then pin_hash
        when v_pin is null then null
        else encode(digest(v_pin, 'sha256'), 'hex')
      end
  where token = p_token
    and user_id = auth.uid()
    and revoked_at is null
  returning * into v_row;

  if not found then raise exception 'الرابط غير موجود أو غير فعال'; end if;

  return jsonb_build_object('token', v_row.token, 'expires_at', v_row.expires_at, 'max_views', v_row.max_views, 'view_count', v_row.view_count, 'created_at', v_row.created_at, 'has_pin', v_row.pin_hash is not null);
end;
$$;

revoke all on function public.update_paper_ledger_share_token_v4(uuid, timestamptz, integer, text, boolean) from public, anon;
grant execute on function public.update_paper_ledger_share_token_v4(uuid, timestamptz, integer, text, boolean) to authenticated;

notify pgrst, 'reload schema';

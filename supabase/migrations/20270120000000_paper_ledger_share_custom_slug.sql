-- Custom editable public URL alias. The UUID token remains the internal credential.

alter table if exists public.paper_ledger_share_tokens
  add column if not exists share_slug text;

create unique index if not exists paper_ledger_share_tokens_slug_uidx
  on public.paper_ledger_share_tokens(share_slug)
  where share_slug is not null;

update public.paper_ledger_share_tokens
set share_slug = 'ledger-' || left(replace(token::text, '-', ''), 12)
where share_slug is null;

create or replace function public.get_paper_ledger_share_settings_v4(p_customer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_row public.paper_ledger_share_tokens;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select * into v_row
  from public.paper_ledger_share_tokens
  where customer_id = p_customer_id and user_id = auth.uid() and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (max_views is null or view_count < max_views)
  order by created_at desc limit 1;
  if not found then return null; end if;
  return jsonb_build_object('token', v_row.token, 'share_slug', v_row.share_slug, 'expires_at', v_row.expires_at, 'max_views', v_row.max_views, 'view_count', v_row.view_count, 'has_pin', v_row.pin_hash is not null);
end;
$$;

create or replace function public.update_paper_ledger_share_slug_v4(p_token uuid, p_slug text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_slug text := lower(trim(coalesce(p_slug, ''))); v_row public.paper_ledger_share_tokens;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if v_slug !~ '^[a-z0-9][a-z0-9-]{2,63}$' then raise exception 'اسم الرابط يجب أن يكون 3 إلى 64 حرفًا إنجليزيًا أو رقمًا أو شرطة'; end if;
  update public.paper_ledger_share_tokens set share_slug = v_slug
  where token = p_token and user_id = auth.uid() and revoked_at is null
  returning * into v_row;
  if not found then raise exception 'الرابط غير موجود أو غير فعال'; end if;
  return jsonb_build_object('token', v_row.token, 'share_slug', v_row.share_slug);
exception when unique_violation then
  raise exception 'اسم الرابط مستخدم بالفعل، اختر اسمًا آخر';
end;
$$;

create or replace function public.get_public_paper_ledger_share_by_slug_v4(p_slug text, p_pin text default null, p_user_agent text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare v_token uuid;
begin
  select token into v_token
  from public.paper_ledger_share_tokens
  where share_slug = lower(trim(p_slug)) and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (max_views is null or view_count < max_views)
  limit 1;
  if v_token is null then return null; end if;
  return public.get_public_paper_ledger_share_v4(v_token, p_pin, p_user_agent);
end;
$$;

revoke all on function public.get_paper_ledger_share_settings_v4(uuid) from public, anon;
grant execute on function public.get_paper_ledger_share_settings_v4(uuid) to authenticated;
revoke all on function public.update_paper_ledger_share_slug_v4(uuid, text) from public, anon;
grant execute on function public.update_paper_ledger_share_slug_v4(uuid, text) to authenticated;
revoke all on function public.get_public_paper_ledger_share_by_slug_v4(text, text, text) from public;
grant execute on function public.get_public_paper_ledger_share_by_slug_v4(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

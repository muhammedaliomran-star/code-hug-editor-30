-- السماح بمدد مشاركة قصيرة مثل نصف ساعة وساعة.
-- يمنع فقط المدة المنتهية، ولا يفرض حدًا أدنى قدره ساعة.

create or replace function public.create_paper_ledger_share_token(
  p_customer_id uuid,
  p_expires_at timestamptz default (now() + interval '30 days'),
  p_max_views integer default null,
  p_pin text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token uuid;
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

  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'تاريخ انتهاء الرابط يجب أن يكون في المستقبل';
  end if;

  if p_max_views is not null and p_max_views <= 0 then
    raise exception 'الحد الأقصى للمشاهدات يجب أن يكون أكبر من صفر';
  end if;

  if v_pin is not null and length(v_pin) < 4 then
    raise exception 'رمز PIN يجب أن يكون 4 أرقام على الأقل';
  end if;

  update public.paper_ledger_share_tokens
  set revoked_at = now()
  where customer_id = p_customer_id
    and user_id = auth.uid()
    and revoked_at is null;

  insert into public.paper_ledger_share_tokens(
    user_id,
    customer_id,
    expires_at,
    max_views,
    view_count,
    pin_hash
  )
  values (
    auth.uid(),
    p_customer_id,
    p_expires_at,
    p_max_views,
    0,
    case
      when v_pin is null then null
      else encode(digest(v_pin, 'sha256'), 'hex')
    end
  )
  returning token into v_token;

  return v_token;
end;
$$;

create or replace function public.update_paper_ledger_share_settings(
  p_customer_id uuid,
  p_expires_at timestamptz,
  p_max_views integer,
  p_pin text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_share public.paper_ledger_share_tokens;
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

  if p_expires_at is null or p_expires_at <= now() then
    raise exception 'تاريخ انتهاء الرابط يجب أن يكون في المستقبل';
  end if;

  if p_max_views is not null and p_max_views <= 0 then
    raise exception 'الحد الأقصى للمشاهدات يجب أن يكون أكبر من صفر';
  end if;

  if v_pin is not null and length(v_pin) < 4 then
    raise exception 'رمز PIN يجب أن يكون 4 أرقام على الأقل';
  end if;

  update public.paper_ledger_share_tokens
  set
    expires_at = p_expires_at,
    max_views = p_max_views,
    pin_hash = case
      when v_pin is null then null
      else encode(digest(v_pin, 'sha256'), 'hex')
    end
  where customer_id = p_customer_id
    and user_id = auth.uid()
    and revoked_at is null
  returning * into v_share;

  if not found then
    raise exception 'لا يوجد رابط مشاركة فعال لهذا العميل';
  end if;

  return jsonb_build_object(
    'token', v_share.token,
    'created_at', v_share.created_at,
    'expires_at', v_share.expires_at,
    'max_views', v_share.max_views,
    'view_count', v_share.view_count,
    'last_viewed_at', v_share.last_viewed_at,
    'has_pin', v_share.pin_hash is not null,
    'active', v_share.expires_at > now()
      and (v_share.max_views is null or v_share.view_count < v_share.max_views)
  );
end;
$$;

revoke all on function public.create_paper_ledger_share_token(uuid, timestamptz, integer, text)
from public, anon;
grant execute on function public.create_paper_ledger_share_token(uuid, timestamptz, integer, text)
to authenticated;

revoke all on function public.update_paper_ledger_share_settings(uuid, timestamptz, integer, text)
from public, anon;
grant execute on function public.update_paper_ledger_share_settings(uuid, timestamptz, integer, text)
to authenticated;

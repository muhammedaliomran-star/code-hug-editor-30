-- Keep financial audit actor names readable even when an old user has no profile row.
-- Run this migration in Supabase SQL Editor or through the normal migration runner.

insert into public.profiles (id, display_name)
select
  u.id,
  coalesce(
    nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
    nullif(trim(u.raw_user_meta_data->>'name'), ''),
    nullif(trim(u.raw_user_meta_data->>'display_name'), ''),
    nullif(trim(u.email), ''),
    'مستخدم بدون اسم'
  )
from auth.users u
on conflict (id) do update
set display_name = case
  when nullif(trim(public.profiles.display_name), '') is null
    then excluded.display_name
  else public.profiles.display_name
end;

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(new.raw_user_meta_data->>'name'), ''),
      nullif(trim(new.raw_user_meta_data->>'display_name'), ''),
      nullif(trim(new.email), ''),
      'مستخدم بدون اسم'
    )
  )
  on conflict (id) do update
  set display_name = case
    when nullif(trim(public.profiles.display_name), '') is null
      then excluded.display_name
    else public.profiles.display_name
  end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_new_user_profile();

create or replace function public.get_payment_financial_audit(
  p_record_type text default null,
  p_operation text default null,
  p_actor_user_id uuid default null,
  p_date_from timestamptz default null,
  p_date_to timestamptz default null
) returns table(
  id uuid,
  record_type text,
  record_id uuid,
  operation text,
  before_data jsonb,
  after_data jsonb,
  reason text,
  actor_user_id uuid,
  actor_name text,
  created_at timestamptz
)
language sql
security definer
set search_path = public
as $$
  select
    e.id,
    e.record_type,
    e.record_id,
    e.operation,
    e.before_data,
    e.after_data,
    e.reason,
    e.actor_user_id,
    coalesce(
      nullif(trim(p.display_name), ''),
      nullif(trim(u.raw_user_meta_data->>'full_name'), ''),
      nullif(trim(u.raw_user_meta_data->>'name'), ''),
      nullif(trim(u.raw_user_meta_data->>'display_name'), ''),
      nullif(trim(u.email), ''),
      e.after_data->>'created_by_name',
      e.before_data->>'created_by_name',
      case when e.actor_user_id is null then 'النظام' else 'مستخدم بدون اسم' end
    ) as actor_name,
    e.created_at
  from public.audit_events e
  left join public.profiles p on p.id = e.actor_user_id
  left join auth.users u on u.id = e.actor_user_id
  where e.user_id = auth.uid()
    and e.record_type in ('payment_vouchers', 'payments', 'treasury_transactions')
    and (nullif(trim(coalesce(p_record_type, '')), '') is null or e.record_type = p_record_type)
    and (nullif(trim(coalesce(p_operation, '')), '') is null or e.operation = p_operation)
    and (p_actor_user_id is null or e.actor_user_id = p_actor_user_id)
    and (p_date_from is null or e.created_at >= p_date_from)
    and (p_date_to is null or e.created_at <= p_date_to)
  order by e.created_at desc
  limit 500;
$$;

revoke all on function public.handle_new_user_profile() from public, anon, authenticated;
revoke all on function public.get_payment_financial_audit(text,text,uuid,timestamptz,timestamptz) from public, anon;
grant execute on function public.get_payment_financial_audit(text,text,uuid,timestamptz,timestamptz) to authenticated;

-- Step 5: owner-only access log for paper-ledger share links.

create or replace function public.get_paper_ledger_share_access_log_v4(
  p_customer_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'accessed_at', recent.accessed_at,
        'user_agent', recent.user_agent,
        'user_agent_label', case
          when recent.user_agent ilike '%android%' then 'هاتف Android'
          when recent.user_agent ilike '%iphone%' or recent.user_agent ilike '%ipad%' then 'جهاز Apple'
          when recent.user_agent ilike '%windows%' then 'متصفح Windows'
          when recent.user_agent ilike '%macintosh%' then 'متصفح Mac'
          else 'جهاز غير معروف'
        end
      )
      order by recent.accessed_at desc
    )
    from (
      select l.accessed_at, l.user_agent
      from public.paper_ledger_share_access_logs l
      where l.customer_id = p_customer_id
        and l.user_id = auth.uid()
      order by l.accessed_at desc
      limit 20
    ) recent
  ), '[]'::jsonb);
end;
$$;

revoke all
on function public.get_paper_ledger_share_access_log_v4(uuid)
from public, anon;

grant execute
on function public.get_paper_ledger_share_access_log_v4(uuid)
to authenticated;

notify pgrst, 'reload schema';

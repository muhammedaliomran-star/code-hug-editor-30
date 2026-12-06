-- Server-side customer lookup for the paper ledger page.

create or replace function public.search_customers_for_paper_ledger(
  p_query text default null,
  p_limit integer default 12,
  p_offset integer default 0
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_query text := lower(trim(coalesce(p_query, '')));
  v_result jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select coalesce(jsonb_agg(to_jsonb(result_row) order by result_row.name), '[]'::jsonb)
  into v_result
  from (
    select
      c.id,
      c.customer_code,
      c.name,
      c.phone,
      c.frozen,
      c.status
    from public.customers c
    where c.user_id = auth.uid()
      and (
        v_query = ''
        or lower(coalesce(c.name, '')) like '%' || v_query || '%'
        or lower(coalesce(c.phone, '')) like '%' || v_query || '%'
        or lower(coalesce(c.customer_code::text, '')) like '%' || v_query || '%'
      )
    order by c.name
    limit greatest(1, least(coalesce(p_limit, 12), 50))
    offset greatest(coalesce(p_offset, 0), 0)
  ) result_row;

  return v_result;
end;
$$;

revoke all
on function public.search_customers_for_paper_ledger(text, integer, integer)
from public, anon;

grant execute
on function public.search_customers_for_paper_ledger(text, integer, integer)
to authenticated;

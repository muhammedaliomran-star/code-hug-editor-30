-- Server-side return filters and summary reporting.

alter table public.return_records
  add column if not exists created_by uuid references auth.users(id) on delete set null;

update public.return_records
set created_by = user_id
where created_by is null;

alter table public.return_records
  alter column created_by set default auth.uid();

create index if not exists return_records_created_by_idx
  on public.return_records(user_id, created_by, created_at desc);

create or replace function public.search_return_ids_filtered(
  p_search text default null,
  p_type text default null,
  p_status text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_party_id uuid default null,
  p_actor_id uuid default null
)
returns table(id uuid)
language sql
security invoker
set search_path = public
as $$
  select rr.id
  from public.return_records rr
  left join public.invoices i on i.id = rr.invoice_id and i.user_id = auth.uid()
  left join public.customers c on c.id = i.customer_id and c.user_id = auth.uid()
  left join public.purchases pu on pu.id = rr.purchase_id and pu.user_id = auth.uid()
  left join public.suppliers s on s.id = pu.supplier_id and s.user_id = auth.uid()
  where rr.user_id = auth.uid()
    and (nullif(p_type, '') is null or rr.type = p_type)
    and (nullif(p_status, '') is null or rr.status = p_status)
    and (p_date_from is null or rr.created_at >= p_date_from::timestamptz)
    and (p_date_to is null or rr.created_at < (p_date_to + 1)::timestamptz)
    and (p_party_id is null or c.id = p_party_id or s.id = p_party_id)
    and (p_actor_id is null or rr.created_by = p_actor_id)
    and (
      nullif(trim(coalesce(p_search, '')), '') is null
      or rr.id::text ilike '%' || trim(p_search) || '%'
      or coalesce(rr.invoice_id::text, '') ilike '%' || trim(p_search) || '%'
      or coalesce(rr.purchase_id::text, '') ilike '%' || trim(p_search) || '%'
      or coalesce(i.invoice_number::text, '') ilike '%' || trim(p_search) || '%'
      or coalesce(pu.purchase_number::text, '') ilike '%' || trim(p_search) || '%'
      or coalesce(c.name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(s.name, '') ilike '%' || trim(p_search) || '%'
      or coalesce(rr.reason, '') ilike '%' || trim(p_search) || '%'
    );
$$;

create or replace function public.get_returns_summary(
  p_search text default null,
  p_type text default null,
  p_status text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_party_id uuid default null,
  p_actor_id uuid default null
)
returns jsonb
language sql
security invoker
set search_path = public
as $$
  with filtered as (
    select rr.*
    from public.return_records rr
    where rr.id in (
      select id from public.search_return_ids_filtered(
        p_search, p_type, p_status, p_date_from, p_date_to, p_party_id, p_actor_id
      )
    )
  )
  select jsonb_build_object(
    'total_amount', coalesce(sum(total_amount), 0),
    'sales_amount', coalesce(sum(total_amount) filter (where type = 'sale'), 0),
    'supplier_amount', coalesce(sum(total_amount) filter (where type = 'supplier'), 0),
    'operation_count', count(*)
  )
  from filtered;
$$;

revoke all on function public.search_return_ids_filtered(text,text,text,date,date,uuid,uuid) from public, anon;
grant execute on function public.search_return_ids_filtered(text,text,text,date,date,uuid,uuid) to authenticated;
revoke all on function public.get_returns_summary(text,text,text,date,date,uuid,uuid) from public, anon;
grant execute on function public.get_returns_summary(text,text,text,date,date,uuid,uuid) to authenticated;

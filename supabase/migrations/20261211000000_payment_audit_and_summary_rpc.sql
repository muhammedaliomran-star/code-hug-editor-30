-- Server-side payment summary and financial audit feed.

create index if not exists audit_events_financial_feed_idx
on public.audit_events(user_id, record_type, operation, created_at desc);

create or replace function public.get_payment_voucher_summary(
  p_search text default null,
  p_type text default null,
  p_payment_method text default null,
  p_account_id text default null,
  p_status text default null,
  p_date_from date default null,
  p_date_to date default null
) returns jsonb
language sql
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'receipts', coalesce(sum(v.amount) filter (where v.type = 'receipt'), 0) / 100.0,
    'payments', coalesce(sum(v.amount) filter (where v.type = 'payment'), 0) / 100.0,
    'balance', (
      coalesce(sum(v.amount) filter (where v.type = 'receipt'), 0)
      - coalesce(sum(v.amount) filter (where v.type = 'payment'), 0)
    ) / 100.0,
    'count', count(*)
  )
  from public.payment_vouchers v
  left join public.payments pay
    on pay.id = v.payment_id
   and pay.user_id = auth.uid()
  left join public.invoices i
    on i.id = pay.invoice_id
   and i.user_id = auth.uid()
  left join public.customers c
    on c.id = v.customer_id
   and c.user_id = auth.uid()
  left join public.suppliers s
    on s.id = v.supplier_id
   and s.user_id = auth.uid()
  where v.user_id = auth.uid()
    and (nullif(trim(coalesce(p_type, '')), '') is null or v.type = p_type)
    and (nullif(trim(coalesce(p_payment_method, '')), '') is null or v.payment_method = p_payment_method)
    and (nullif(trim(coalesce(p_account_id, '')), '') is null or v.account_id = p_account_id)
    and (nullif(trim(coalesce(p_status, '')), '') is null or v.status = p_status)
    and (p_date_from is null or v.voucher_date >= p_date_from)
    and (p_date_to is null or v.voucher_date <= p_date_to)
    and (
      nullif(trim(coalesce(p_search, '')), '') is null
      or v.description ilike '%' || trim(p_search) || '%'
      or v.voucher_number::text ilike '%' || trim(p_search) || '%'
      or i.invoice_number::text ilike '%' || trim(p_search) || '%'
      or c.name ilike '%' || trim(p_search) || '%'
      or c.phone ilike '%' || trim(p_search) || '%'
      or s.name ilike '%' || trim(p_search) || '%'
      or s.contact ilike '%' || trim(p_search) || '%'
    );
$$;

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
    coalesce(nullif(p.display_name, ''), e.after_data->>'created_by_name', e.before_data->>'created_by_name') as actor_name,
    e.created_at
  from public.audit_events e
  left join public.profiles p on p.id = e.actor_user_id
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

revoke all on function public.get_payment_voucher_summary(text,text,text,text,text,date,date) from public, anon;
grant execute on function public.get_payment_voucher_summary(text,text,text,text,text,date,date) to authenticated;
revoke all on function public.get_payment_financial_audit(text,text,uuid,timestamptz,timestamptz) from public, anon;
grant execute on function public.get_payment_financial_audit(text,text,uuid,timestamptz,timestamptz) to authenticated;

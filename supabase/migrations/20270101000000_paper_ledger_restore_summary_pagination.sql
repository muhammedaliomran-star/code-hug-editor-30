-- Paper-ledger restore, server-side summary, and paginated timeline.

create index if not exists customer_legacy_paper_payments_customer_date_idx
on public.customer_legacy_paper_payments(user_id, customer_id, paid_date desc, created_at desc);

create index if not exists customer_legacy_paper_payment_items_payment_date_idx
on public.customer_legacy_paper_payment_items(user_id, payment_id, acquired_date desc, created_at desc);

drop trigger if exists audit_customer_legacy_paper_payments on public.customer_legacy_paper_payments;
create trigger audit_customer_legacy_paper_payments
after insert or update or delete on public.customer_legacy_paper_payments
for each row execute function public.audit_row_change();

create or replace function public.restore_customer_legacy_paper_payment(
  p_payment_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.customer_legacy_paper_payments;
  v_replay boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select * into v_row
  from public.customer_legacy_paper_payments
  where id = p_payment_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'سداد الدفتر الورقي غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if v_row.voided_at is null then
    v_replay := true;
  else
    update public.customer_legacy_paper_payments
    set voided_at = null,
        void_reason = null
    where id = p_payment_id
      and user_id = auth.uid();

    select * into v_row
    from public.customer_legacy_paper_payments
    where id = p_payment_id
      and user_id = auth.uid();
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'customer_id', v_row.customer_id,
    'paper_month', v_row.paper_month,
    'paid_date', v_row.paid_date,
    'amount_cents', v_row.amount,
    'notes', v_row.notes,
    'voided', v_row.voided_at is not null,
    'voided_at', v_row.voided_at,
    'void_reason', v_row.void_reason,
    'idempotent_replay', v_replay
  );
end;
$$;

revoke all on function public.restore_customer_legacy_paper_payment(uuid) from public, anon;
grant execute on function public.restore_customer_legacy_paper_payment(uuid) to authenticated;

create or replace function public.get_customer_paper_ledger_summary(
  p_customer_id uuid,
  p_from_date date default null,
  p_to_date date default null
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_from date := p_from_date;
  v_to date := coalesce(p_to_date, current_date);
  v_customer_exists boolean;
  v_first_date date;
  v_total_months integer := 0;
  v_paid_months integer := 0;
  v_payment_count integer := 0;
  v_product_count integer := 0;
  v_total_amount bigint := 0;
  v_purchase_total bigint := 0;
  v_sale_total bigint := 0;
  v_profit_total bigint := 0;
  v_latest_payment date;
  v_latest_product date;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select exists(
    select 1 from public.customers
    where id = p_customer_id and user_id = auth.uid()
  ) into v_customer_exists;

  if not v_customer_exists then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if v_from is null then
    select min(event_date) into v_first_date
    from (
      select pp.paid_date as event_date
      from public.customer_legacy_paper_payments pp
      where pp.customer_id = p_customer_id
        and pp.user_id = auth.uid()
        and pp.voided_at is null
        and pp.amount > 0
      union all
      select pi.acquired_date
      from public.customer_legacy_paper_payment_items pi
      join public.customer_legacy_paper_payments pp on pp.id = pi.payment_id
      where pp.customer_id = p_customer_id
        and pp.user_id = auth.uid()
        and pi.user_id = auth.uid()
        and pp.voided_at is null
    ) events;
    v_from := coalesce(v_first_date, v_to);
  end if;

  if v_from > v_to then
    v_from := v_to;
  end if;

  select count(*) into v_total_months
  from generate_series(
    date_trunc('month', v_from)::date,
    date_trunc('month', v_to)::date,
    interval '1 month'
  );

  select
    count(*)::integer,
    coalesce(sum(pp.amount), 0)::bigint,
    count(distinct date_trunc('month', pp.paid_date))::integer,
    max(pp.paid_date)
  into v_payment_count, v_total_amount, v_paid_months, v_latest_payment
  from public.customer_legacy_paper_payments pp
  where pp.customer_id = p_customer_id
    and pp.user_id = auth.uid()
    and pp.voided_at is null
    and pp.amount > 0
    and pp.paid_date between v_from and v_to;

  select
    count(*)::integer,
    coalesce(sum(pi.purchase_total), 0)::bigint,
    coalesce(sum(pi.sale_total), 0)::bigint,
    coalesce(sum(pi.profit_amount), 0)::bigint,
    max(pi.acquired_date)
  into v_product_count, v_purchase_total, v_sale_total, v_profit_total, v_latest_product
  from public.customer_legacy_paper_payment_items pi
  join public.customer_legacy_paper_payments pp on pp.id = pi.payment_id
  where pp.customer_id = p_customer_id
    and pp.user_id = auth.uid()
    and pi.user_id = auth.uid()
    and pp.voided_at is null
    and pi.acquired_date between v_from and v_to;

  return jsonb_build_object(
    'from_date', v_from,
    'to_date', v_to,
    'payment_count', v_payment_count,
    'product_count', v_product_count,
    'total_amount_cents', v_total_amount,
    'purchase_total_cents', v_purchase_total,
    'sale_total_cents', v_sale_total,
    'profit_total_cents', v_profit_total,
    'paid_months', v_paid_months,
    'total_months', v_total_months,
    'missed_months', greatest(v_total_months - v_paid_months, 0),
    'latest_payment_date', v_latest_payment,
    'latest_product_date', v_latest_product
  );
end;
$$;

revoke all on function public.get_customer_paper_ledger_summary(uuid, date, date) from public, anon;
grant execute on function public.get_customer_paper_ledger_summary(uuid, date, date) to authenticated;

create or replace function public.get_customer_paper_ledger_timeline_page(
  p_customer_id uuid,
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_customer_exists boolean;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total integer := 0;
  v_items jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;

  select exists(
    select 1 from public.customers
    where id = p_customer_id and user_id = auth.uid()
  ) into v_customer_exists;

  if not v_customer_exists then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  with events as (
    select
      pp.id,
      'payment'::text as event_type,
      pp.paid_date as event_date,
      2 as sort_order,
      pp.created_at,
      pp.amount as amount_cents,
      pp.notes,
      pp.voided_at is not null as voided,
      pp.voided_at,
      pp.void_reason,
      null::text as product_name,
      null::numeric as quantity,
      null::bigint as purchase_total_cents,
      null::bigint as sale_total_cents,
      null::bigint as profit_amount_cents,
      null::numeric as profit_percentage,
      pp.id as payment_id
    from public.customer_legacy_paper_payments pp
    where pp.customer_id = p_customer_id
      and pp.user_id = auth.uid()
      and pp.amount > 0

    union all

    select
      pi.id,
      'product'::text as event_type,
      pi.acquired_date as event_date,
      1 as sort_order,
      pi.created_at,
      null::bigint as amount_cents,
      null::text as notes,
      pp.voided_at is not null as voided,
      pp.voided_at,
      pp.void_reason,
      pi.product_name,
      pi.quantity,
      pi.purchase_total as purchase_total_cents,
      pi.sale_total as sale_total_cents,
      pi.profit_amount as profit_amount_cents,
      pi.profit_percentage,
      pi.payment_id
    from public.customer_legacy_paper_payment_items pi
    join public.customer_legacy_paper_payments pp on pp.id = pi.payment_id
    where pp.customer_id = p_customer_id
      and pp.user_id = auth.uid()
      and pi.user_id = auth.uid()
  )
  select count(*) into v_total from events;

  with events as (
    select
      pp.id,
      'payment'::text as event_type,
      pp.paid_date as event_date,
      2 as sort_order,
      pp.created_at,
      pp.amount as amount_cents,
      pp.notes,
      pp.voided_at is not null as voided,
      pp.voided_at,
      pp.void_reason,
      null::text as product_name,
      null::numeric as quantity,
      null::bigint as purchase_total_cents,
      null::bigint as sale_total_cents,
      null::bigint as profit_amount_cents,
      null::numeric as profit_percentage,
      pp.id as payment_id
    from public.customer_legacy_paper_payments pp
    where pp.customer_id = p_customer_id and pp.user_id = auth.uid() and pp.amount > 0
    union all
    select
      pi.id,
      'product'::text,
      pi.acquired_date,
      1,
      pi.created_at,
      null::bigint,
      null::text,
      pp.voided_at is not null,
      pp.voided_at,
      pp.void_reason,
      pi.product_name,
      pi.quantity,
      pi.purchase_total,
      pi.sale_total,
      pi.profit_amount,
      pi.profit_percentage,
      pi.payment_id
    from public.customer_legacy_paper_payment_items pi
    join public.customer_legacy_paper_payments pp on pp.id = pi.payment_id
    where pp.customer_id = p_customer_id and pp.user_id = auth.uid() and pi.user_id = auth.uid()
  )
  select coalesce(jsonb_agg(to_jsonb(page_row) order by page_row.event_date desc, page_row.sort_order, page_row.created_at desc), '[]'::jsonb)
  into v_items
  from (
    select * from events
    order by event_date desc, sort_order, created_at desc
    limit v_limit offset v_offset
  ) page_row;

  return jsonb_build_object(
    'items', v_items,
    'total_count', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'has_more', v_offset + jsonb_array_length(v_items) < v_total
  );
end;
$$;

revoke all on function public.get_customer_paper_ledger_timeline_page(uuid, integer, integer) from public, anon;
grant execute on function public.get_customer_paper_ledger_timeline_page(uuid, integer, integer) to authenticated;

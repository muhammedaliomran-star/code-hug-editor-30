-- Preserve financial history: voiding a voucher/payment creates a compensating
-- treasury movement instead of deleting the original movement.

create or replace function public.reverse_treasury_transaction(
  p_original_id uuid,
  p_user_id uuid,
  p_original_reference text,
  p_reversal_reference text,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_original public.treasury_transactions;
begin
  if p_user_id is null then
    raise exception 'Not authenticated';
  end if;

  if exists (
    select 1 from public.treasury_transactions
    where user_id = p_user_id and reference_number = p_reversal_reference
  ) then
    return;
  end if;

  select * into v_original
  from public.treasury_transactions
  where id = p_original_id
    and user_id = p_user_id
    and reference_number = p_original_reference
  for update;

  if not found then
    return;
  end if;

  insert into public.treasury_transactions(
    id, user_id, from_account_id, to_account_id, type, amount,
    category, description, reference_number, created_at
  ) values (
    gen_random_uuid(),
    v_original.user_id,
    v_original.to_account_id,
    v_original.from_account_id,
    case when v_original.type = 'manual_in' then 'manual_out' else 'manual_in' end,
    v_original.amount,
    coalesce(v_original.category, 'عكس حركة خزينة'),
    coalesce(nullif(trim(p_reason), ''), 'عكس حركة خزينة: ' || coalesce(v_original.description, 'حركة أصلية')),
    p_reversal_reference,
    now()
  );
end;
$$;

create unique index if not exists treasury_transactions_reversal_reference_uidx
  on public.treasury_transactions(user_id, reference_number)
  where reference_number like 'payment-voucher:void:%'
     or reference_number like 'invoice-payment:void:%';

create or replace function public.sync_payment_voucher_treasury(
  p_voucher_id uuid,
  p_user_id uuid,
  p_type text,
  p_amount numeric,
  p_account_id text,
  p_voucher_date date,
  p_description text,
  p_voided boolean default false
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
  v_reference text := 'payment-voucher:' || p_voucher_id::text;
begin
  if p_voided then
    perform public.reverse_treasury_transaction(
      p_voucher_id,
      p_user_id,
      v_reference,
      'payment-voucher:void:' || p_voucher_id::text,
      coalesce(nullif(trim(p_description), ''), 'إلغاء سند وإنشاء حركة عكسية')
    );
    return;
  end if;

  insert into public.treasury_transactions(
    id, user_id, from_account_id, to_account_id, type, amount,
    category, description, reference_number, created_at
  ) values (
    p_voucher_id,
    p_user_id,
    case when p_type = 'payment' then v_account else null end,
    case when p_type = 'receipt' then v_account else null end,
    case when p_type = 'payment' then 'manual_out' else 'manual_in' end,
    round(coalesce(p_amount, 0) / 100.0, 2),
    case when p_type = 'payment' then 'سند صرف' else 'سند قبض' end,
    coalesce(nullif(trim(p_description), ''), case when p_type = 'payment' then 'سند صرف' else 'سند قبض' end),
    v_reference,
    coalesce(p_voucher_date::timestamptz, now())
  )
  on conflict (id) do update set
    from_account_id = excluded.from_account_id,
    to_account_id = excluded.to_account_id,
    type = excluded.type,
    amount = excluded.amount,
    category = excluded.category,
    description = excluded.description,
    reference_number = excluded.reference_number,
    created_at = excluded.created_at;
end;
$$;

create or replace function public.sync_invoice_payment_treasury(
  p_payment_id uuid,
  p_user_id uuid,
  p_invoice_id uuid,
  p_amount numeric,
  p_paid_at timestamptz,
  p_payment_method text,
  p_account_id text,
  p_voided boolean default false
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(p_payment_method, 'cash') = 'none' then
    return;
  end if;

  if p_voided then
    perform public.reverse_treasury_transaction(
      p_payment_id,
      p_user_id,
      'invoice-payment:' || p_payment_id::text,
      'invoice-payment:void:' || p_payment_id::text,
      'إلغاء دفعة فاتورة وإنشاء حركة عكسية'
    );
    return;
  end if;

  insert into public.treasury_transactions(
    id, user_id, to_account_id, type, amount, category,
    description, reference_number, created_at
  ) values (
    p_payment_id,
    p_user_id,
    coalesce(nullif(p_account_id, ''), 'acc-cash-main'),
    'manual_in',
    round(p_amount / 100.0, 2),
    'تحصيل فواتير',
    'تحصيل دفعة فاتورة',
    'invoice-payment:' || p_payment_id::text,
    coalesce(p_paid_at, now())
  )
  on conflict (id) do update set
    to_account_id = excluded.to_account_id,
    type = excluded.type,
    amount = excluded.amount,
    category = excluded.category,
    description = excluded.description,
    reference_number = excluded.reference_number,
    created_at = excluded.created_at;
end;
$$;

create or replace function public.search_payment_voucher_ids(p_search text)
returns table(id uuid)
language sql
security invoker
set search_path = public
as $$
  select distinct v.id
  from public.payment_vouchers v
  left join public.payments p on p.id = v.payment_id and p.user_id = auth.uid()
  left join public.invoices i on i.id = p.invoice_id and i.user_id = auth.uid()
  left join public.customers c on c.id = v.customer_id and c.user_id = auth.uid()
  left join public.suppliers s on s.id = v.supplier_id and s.user_id = auth.uid()
  where v.user_id = auth.uid()
    and (
      v.voucher_number::text ilike '%' || trim(p_search) || '%'
      or i.invoice_number::text ilike '%' || trim(p_search) || '%'
      or c.phone ilike '%' || trim(p_search) || '%'
      or s.contact ilike '%' || trim(p_search) || '%'
    );
$$;

revoke all on function public.reverse_treasury_transaction(uuid,uuid,text,text,text) from public, anon, authenticated;
revoke all on function public.search_payment_voucher_ids(text) from public, anon;
grant execute on function public.search_payment_voucher_ids(text) to authenticated;

-- Complete payment-voucher accounting: canonical methods, atomic treasury movements,
-- and safe reconciliation for existing active vouchers.

create or replace function public.normalize_payment_method(p_method text)
returns text
language sql
immutable
as $$
  select case
    when lower(trim(coalesce(p_method, ''))) in ('cash', 'كاش', 'نقدي', 'نقدى', 'cash payment') then 'cash'
    when lower(trim(coalesce(p_method, ''))) in ('bank_transfer', 'bank', 'electronic', 'تحويل', 'تحويل بنكي', 'تحويل بنكى', 'إنستاباي', 'instapay') then 'bank_transfer'
    when lower(trim(coalesce(p_method, ''))) in ('check', 'cheque', 'شيك', 'شيك بنكي', 'شيك بنكى') then 'check'
    when lower(trim(coalesce(p_method, ''))) in ('vodafone_cash', 'vodafone', 'فودافون كاش', 'محفظة إلكترونية', 'محفظة الكترونية') then 'vodafone_cash'
    else 'other'
  end
$$;

alter table public.payment_vouchers
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists created_by_name text;

update public.payment_vouchers
set created_by = user_id
where created_by is null;

update public.payment_vouchers v
set created_by_name = nullif(p.display_name, '')
from public.profiles p
where v.created_by = p.id
  and v.created_by_name is null;

drop trigger if exists audit_payment_vouchers on public.payment_vouchers;
create trigger audit_payment_vouchers
after insert or update or delete on public.payment_vouchers
for each row execute function public.audit_row_change();

update public.payments
set payment_method = public.normalize_payment_method(payment_method)
where payment_method is not null;

update public.payment_vouchers
set payment_method = public.normalize_payment_method(payment_method)
where payment_method is not null;

create or replace function public.normalize_payment_method_trigger()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.payment_method := public.normalize_payment_method(new.payment_method);
  return new;
end;
$$;

drop trigger if exists normalize_payments_payment_method on public.payments;
create trigger normalize_payments_payment_method
before insert or update of payment_method on public.payments
for each row execute function public.normalize_payment_method_trigger();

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
    delete from public.treasury_transactions
    where id = p_voucher_id and user_id = p_user_id and reference_number = v_reference;
    return;
  end if;

  insert into public.treasury_transactions(
    id, user_id, from_account_id, to_account_id, type, amount,
    category, description, reference_number, created_at
  )
  values (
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

create or replace function public.create_payment_voucher(
  p_voucher_id uuid,
  p_customer_id uuid default null,
  p_supplier_id uuid default null,
  p_payment_id uuid default null,
  p_amount numeric default 0,
  p_type text default 'receipt',
  p_payment_method text default 'cash',
  p_account_id text default null,
  p_description text default null,
  p_voucher_date date default current_date
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.payment_vouchers;
  v_row public.payment_vouchers;
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'مبلغ السند يجب أن يكون أكبر من صفر'; end if;
  if p_type not in ('receipt', 'payment') then raise exception 'نوع السند غير صحيح'; end if;
  if p_customer_id is null and p_supplier_id is null then raise exception 'يجب اختيار جهة السند'; end if;
  if p_customer_id is not null and p_supplier_id is not null then raise exception 'لا يمكن ربط السند بعميل ومورد معًا'; end if;
  if v_account <> 'acc-cash-main' and not exists (
    select 1 from public.treasury_accounts a
    where a.user_id = auth.uid()
      and a.active
      and (a.local_key = v_account or a.id::text = v_account)
  ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  select * into v_existing from public.payment_vouchers where id = p_voucher_id and user_id = auth.uid();
  if found then
    return jsonb_build_object('id', v_existing.id, 'voucher_number', v_existing.voucher_number, 'status', v_existing.status);
  end if;

  insert into public.payment_vouchers(
    id, user_id, customer_id, supplier_id, payment_id, amount, type,
    payment_method, account_id, description, voucher_date, status,
    created_by, created_by_name
  ) values (
    p_voucher_id, auth.uid(), p_customer_id, p_supplier_id, p_payment_id,
    p_amount, p_type, public.normalize_payment_method(p_payment_method),
    v_account,
    nullif(trim(p_description), ''), coalesce(p_voucher_date, current_date), 'active',
    auth.uid(),
    coalesce(auth.jwt()->'user_metadata'->>'full_name', auth.jwt()->'user_metadata'->>'name', auth.email())
  ) returning * into v_row;

  -- A voucher linked to an invoice payment is a receipt document only.
  -- The invoice-payment RPC already owns the atomic treasury movement.
  if v_row.payment_id is null then
    perform public.sync_payment_voucher_treasury(v_row.id, auth.uid(), v_row.type, v_row.amount, v_row.account_id, v_row.voucher_date, v_row.description, false);
  end if;
  return jsonb_build_object('id', v_row.id, 'voucher_number', v_row.voucher_number, 'status', v_row.status);
end;
$$;

create or replace function public.update_payment_voucher(
  p_voucher_id uuid,
  p_customer_id uuid,
  p_supplier_id uuid,
  p_amount numeric,
  p_type text,
  p_payment_method text,
  p_account_id text,
  p_description text,
  p_voucher_date date
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.payment_vouchers;
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'مبلغ السند يجب أن يكون أكبر من صفر'; end if;
  if p_type not in ('receipt', 'payment') then raise exception 'نوع السند غير صحيح'; end if;
  if p_customer_id is null and p_supplier_id is null then raise exception 'يجب اختيار جهة السند'; end if;
  if p_customer_id is not null and p_supplier_id is not null then raise exception 'لا يمكن ربط السند بعميل ومورد معًا'; end if;
  if v_account <> 'acc-cash-main' and not exists (
    select 1 from public.treasury_accounts a
    where a.user_id = auth.uid()
      and a.active
      and (a.local_key = v_account or a.id::text = v_account)
  ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  update public.payment_vouchers set
    customer_id = p_customer_id,
    supplier_id = p_supplier_id,
    amount = p_amount,
    type = p_type,
    payment_method = public.normalize_payment_method(p_payment_method),
    account_id = v_account,
    description = nullif(trim(p_description), ''),
    voucher_date = coalesce(p_voucher_date, voucher_date)
  where id = p_voucher_id and user_id = auth.uid() and status = 'active'
  returning * into v_row;

  if not found then raise exception 'السند غير موجود أو ملغى'; end if;
  if v_row.payment_id is null then
    perform public.sync_payment_voucher_treasury(v_row.id, auth.uid(), v_row.type, v_row.amount, v_row.account_id, v_row.voucher_date, v_row.description, false);
  end if;
  return jsonb_build_object('id', v_row.id, 'voucher_number', v_row.voucher_number, 'status', v_row.status);
end;
$$;

create or replace function public.void_payment_voucher(p_voucher_id uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare v_row public.payment_vouchers;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  update public.payment_vouchers set status = 'voided', voided_at = now(), void_reason = nullif(trim(p_reason), '')
  where id = p_voucher_id and user_id = auth.uid() and status = 'active'
  returning * into v_row;
  if not found then raise exception 'السند غير موجود أو ملغى بالفعل'; end if;
  if v_row.payment_id is null then
    perform public.sync_payment_voucher_treasury(v_row.id, auth.uid(), v_row.type, v_row.amount, v_row.account_id, v_row.voucher_date, v_row.description, true);
  end if;
  return jsonb_build_object('id', v_row.id, 'voucher_number', v_row.voucher_number, 'status', v_row.status);
end;
$$;

insert into public.treasury_transactions(
  id, user_id, from_account_id, to_account_id, type, amount, category,
  description, reference_number, created_at
)
select
  v.id,
  v.user_id,
  case when v.type = 'payment' then coalesce(nullif(v.account_id, ''), 'acc-cash-main') else null end,
  case when v.type = 'receipt' then coalesce(nullif(v.account_id, ''), 'acc-cash-main') else null end,
  case when v.type = 'payment' then 'manual_out' else 'manual_in' end,
  round(v.amount / 100.0, 2),
  case when v.type = 'payment' then 'سند صرف' else 'سند قبض' end,
  coalesce(v.description, case when v.type = 'payment' then 'سند صرف' else 'سند قبض' end),
  'payment-voucher:' || v.id::text,
  v.voucher_date::timestamptz
from public.payment_vouchers v
where v.status = 'active' and v.payment_id is null
on conflict (id) do update set
  from_account_id = excluded.from_account_id,
  to_account_id = excluded.to_account_id,
  type = excluded.type,
  amount = excluded.amount,
  category = excluded.category,
  description = excluded.description,
  reference_number = excluded.reference_number,
  created_at = excluded.created_at;

revoke all on function public.sync_payment_voucher_treasury(uuid,uuid,text,numeric,text,date,text,boolean) from public, anon, authenticated;
revoke all on function public.normalize_payment_method(text) from public, anon;
grant execute on function public.normalize_payment_method(text) to authenticated;
grant execute on function public.create_payment_voucher(uuid,uuid,uuid,uuid,numeric,text,text,text,text,date) to authenticated;
grant execute on function public.update_payment_voucher(uuid,uuid,uuid,numeric,text,text,text,text,date) to authenticated;
grant execute on function public.void_payment_voucher(uuid,text) to authenticated;

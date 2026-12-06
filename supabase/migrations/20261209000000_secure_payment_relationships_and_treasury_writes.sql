-- Enforce ownership at the database boundary and route treasury writes through
-- authenticated, idempotent RPCs instead of direct table mutations.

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
  v_payment public.payments;
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'مبلغ السند يجب أن يكون أكبر من صفر'; end if;
  if p_type not in ('receipt', 'payment') then raise exception 'نوع السند غير صحيح'; end if;
  if p_customer_id is null and p_supplier_id is null then raise exception 'يجب اختيار جهة السند'; end if;
  if p_customer_id is not null and p_supplier_id is not null then raise exception 'لا يمكن ربط السند بعميل ومورد معًا'; end if;

  if p_customer_id is not null and not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.user_id = auth.uid()
  ) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if p_supplier_id is not null and not exists (
    select 1 from public.suppliers s
    where s.id = p_supplier_id and s.user_id = auth.uid()
  ) then
    raise exception 'المورد غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if p_payment_id is not null then
    if p_type <> 'receipt' or p_customer_id is null then
      raise exception 'دفعة الفاتورة يجب أن تكون سند قبض مرتبطًا بعميل';
    end if;

    select * into v_payment
    from public.payments p
    where p.id = p_payment_id and p.user_id = auth.uid()
    for update;

    if not found then
      raise exception 'الدفعة غير موجودة أو غير تابعة للمستخدم الحالي';
    end if;
    if coalesce(v_payment.voided, false) then
      raise exception 'لا يمكن إنشاء سند لدفعة ملغاة';
    end if;
    if not exists (
      select 1
      from public.invoices i
      where i.id = v_payment.invoice_id
        and i.user_id = auth.uid()
        and i.customer_id = p_customer_id
    ) then
      raise exception 'الدفعة لا تخص العميل المحدد في السند';
    end if;
  end if;

  if v_account <> 'acc-cash-main' and not exists (
    select 1 from public.treasury_accounts a
    where a.user_id = auth.uid()
      and a.active
      and (a.local_key = v_account or a.id::text = v_account)
  ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  select * into v_existing
  from public.payment_vouchers
  where id = p_voucher_id and user_id = auth.uid();

  if found then
    return jsonb_build_object(
      'id', v_existing.id,
      'voucher_number', v_existing.voucher_number,
      'status', v_existing.status,
      'idempotent_replay', true
    );
  end if;

  insert into public.payment_vouchers(
    id, user_id, customer_id, supplier_id, payment_id, amount, type,
    payment_method, account_id, description, voucher_date, status,
    created_by, created_by_name
  ) values (
    p_voucher_id, auth.uid(), p_customer_id, p_supplier_id, p_payment_id,
    p_amount, p_type, public.normalize_payment_method(p_payment_method),
    v_account, nullif(trim(p_description), ''), coalesce(p_voucher_date, current_date), 'active',
    auth.uid(), coalesce(auth.jwt()->'user_metadata'->>'full_name', auth.jwt()->'user_metadata'->>'name', auth.email())
  ) returning * into v_row;

  if v_row.payment_id is null then
    perform public.sync_payment_voucher_treasury(
      v_row.id, auth.uid(), v_row.type, v_row.amount, v_row.account_id,
      v_row.voucher_date, v_row.description, false
    );
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'voucher_number', v_row.voucher_number,
    'status', v_row.status,
    'idempotent_replay', false
  );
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
  v_existing public.payment_vouchers;
  v_row public.payment_vouchers;
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select * into v_existing
  from public.payment_vouchers
  where id = p_voucher_id and user_id = auth.uid()
  for update;

  if not found then raise exception 'السند غير موجود أو غير مسموح'; end if;
  if v_existing.status <> 'active' then raise exception 'لا يمكن تعديل سند ملغى'; end if;
  if v_existing.payment_id is not null then
    raise exception 'لا يمكن تعديل سند مرتبط بدفعة فاتورة؛ عدّل الدفعة الأصلية من شاشة الفاتورة';
  end if;

  if p_amount is null or p_amount <= 0 then raise exception 'مبلغ السند يجب أن يكون أكبر من صفر'; end if;
  if p_type not in ('receipt', 'payment') then raise exception 'نوع السند غير صحيح'; end if;
  if p_customer_id is null and p_supplier_id is null then raise exception 'يجب اختيار جهة السند'; end if;
  if p_customer_id is not null and p_supplier_id is not null then raise exception 'لا يمكن ربط السند بعميل ومورد معًا'; end if;

  if p_customer_id is not null and not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.user_id = auth.uid()
  ) then
    raise exception 'العميل غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if p_supplier_id is not null and not exists (
    select 1 from public.suppliers s
    where s.id = p_supplier_id and s.user_id = auth.uid()
  ) then
    raise exception 'المورد غير موجود أو غير تابع للمستخدم الحالي';
  end if;

  if v_account <> 'acc-cash-main' and not exists (
    select 1 from public.treasury_accounts a
    where a.user_id = auth.uid()
      and a.active
      and (a.local_key = v_account or a.id::text = v_account)
  ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  update public.payment_vouchers
  set customer_id = p_customer_id,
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

  perform public.sync_payment_voucher_treasury(
    v_row.id, auth.uid(), v_row.type, v_row.amount, v_row.account_id,
    v_row.voucher_date, v_row.description, false
  );

  return jsonb_build_object('id', v_row.id, 'voucher_number', v_row.voucher_number, 'status', v_row.status);
end;
$$;

-- Existing treasury rows remain readable, but authenticated clients can no
-- longer insert/update/delete rows directly.
drop policy if exists "Users manage own treasury transactions" on public.treasury_transactions;
drop policy if exists "Users read own treasury transactions" on public.treasury_transactions;
create policy "Users read own treasury transactions"
on public.treasury_transactions
for select to authenticated
using (user_id = auth.uid());

revoke insert, update, delete on public.treasury_transactions from authenticated;
grant select on public.treasury_transactions to authenticated;

create or replace function public.create_manual_treasury_transaction(
  p_transaction_id uuid,
  p_account_id text,
  p_type text,
  p_amount numeric,
  p_category text default 'عام',
  p_description text default null,
  p_reference_number text default null,
  p_created_at timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.treasury_transactions;
  v_account text := coalesce(nullif(trim(p_account_id), ''), 'acc-cash-main');
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_type not in ('in', 'out') then raise exception 'نوع الحركة اليدوية غير صحيح'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'مبلغ الحركة يجب أن يكون أكبر من صفر'; end if;
  if v_account <> 'acc-cash-main' and not exists (
    select 1 from public.treasury_accounts a
    where a.user_id = auth.uid() and a.active
      and (a.local_key = v_account or a.id::text = v_account)
  ) then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  select * into v_existing
  from public.treasury_transactions
  where id = p_transaction_id and user_id = auth.uid()
  for update;
  if found then
    return jsonb_build_object('id', v_existing.id, 'idempotent_replay', true);
  end if;

  insert into public.treasury_transactions(
    id, user_id, from_account_id, to_account_id, type, amount,
    category, description, reference_number, created_at
  ) values (
    p_transaction_id, auth.uid(),
    case when p_type = 'out' then v_account else null end,
    case when p_type = 'in' then v_account else null end,
    case when p_type = 'out' then 'manual_out' else 'manual_in' end,
    p_amount, coalesce(nullif(trim(p_category), ''), 'عام'),
    nullif(trim(p_description), ''), nullif(trim(p_reference_number), ''),
    coalesce(p_created_at, now())
  );

  return jsonb_build_object('id', p_transaction_id, 'idempotent_replay', false);
end;
$$;

create or replace function public.delete_manual_treasury_transaction(
  p_transaction_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  select type into v_type
  from public.treasury_transactions
  where id = p_transaction_id and user_id = auth.uid()
  for update;
  if not found then return jsonb_build_object('deleted', false, 'idempotent_replay', true); end if;
  if v_type not in ('manual_in', 'manual_out') then
    raise exception 'لا يمكن حذف حركة نظامية من هذا المسار';
  end if;
  delete from public.treasury_transactions
  where id = p_transaction_id and user_id = auth.uid();
  return jsonb_build_object('deleted', true, 'id', p_transaction_id);
end;
$$;

create or replace function public.create_treasury_transfer(
  p_transfer_id uuid,
  p_from_account_id text,
  p_to_account_id text,
  p_amount numeric,
  p_fee numeric default 0,
  p_reference_number text default null,
  p_description text default null,
  p_created_at timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.treasury_transactions;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_from_account_id is null or p_to_account_id is null or p_from_account_id = p_to_account_id then
    raise exception 'حسابات التحويل غير صحيحة';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'مبلغ التحويل يجب أن يكون أكبر من صفر'; end if;
  if p_from_account_id <> 'acc-cash-main' and not exists (select 1 from public.treasury_accounts a where a.user_id = auth.uid() and a.active and (a.local_key = p_from_account_id or a.id::text = p_from_account_id)) then
    raise exception 'حساب المصدر غير موجود أو غير فعال';
  end if;
  if p_to_account_id <> 'acc-cash-main' and not exists (select 1 from public.treasury_accounts a where a.user_id = auth.uid() and a.active and (a.local_key = p_to_account_id or a.id::text = p_to_account_id)) then
    raise exception 'حساب الوجهة غير موجود أو غير فعال';
  end if;

  select * into v_existing from public.treasury_transactions where id = p_transfer_id and user_id = auth.uid() for update;
  if found then return jsonb_build_object('id', v_existing.id, 'idempotent_replay', true); end if;

  insert into public.treasury_transactions(
    id, user_id, from_account_id, to_account_id, type, amount, fee,
    category, description, reference_number, created_at
  ) values (
    p_transfer_id, auth.uid(), p_from_account_id, p_to_account_id, 'transfer',
    p_amount, coalesce(p_fee, 0), 'تحويل داخلي', nullif(trim(p_description), ''),
    nullif(trim(p_reference_number), ''), coalesce(p_created_at, now())
  );

  return jsonb_build_object('id', p_transfer_id, 'idempotent_replay', false);
end;
$$;

create or replace function public.delete_treasury_transfer(p_transfer_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  delete from public.treasury_transactions
  where id = p_transfer_id and user_id = auth.uid() and type = 'transfer';
  return jsonb_build_object('id', p_transfer_id, 'deleted', true);
end;
$$;

create or replace function public.delete_treasury_transaction(p_transaction_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;

  select type into v_type
  from public.treasury_transactions
  where id = p_transaction_id and user_id = auth.uid()
  for update;

  if not found then
    return jsonb_build_object('id', p_transaction_id, 'deleted', false, 'idempotent_replay', true);
  end if;

  if v_type not in ('manual_in', 'manual_out', 'transfer') then
    raise exception 'لا يمكن حذف حركة نظامية من هذا المسار';
  end if;

  delete from public.treasury_transactions
  where id = p_transaction_id and user_id = auth.uid();

  return jsonb_build_object('id', p_transaction_id, 'deleted', true);
end;
$$;

revoke all on function public.create_manual_treasury_transaction(uuid,text,text,numeric,text,text,text,timestamptz) from public, anon;
grant execute on function public.create_manual_treasury_transaction(uuid,text,text,numeric,text,text,text,timestamptz) to authenticated;
revoke all on function public.delete_manual_treasury_transaction(uuid) from public, anon;
grant execute on function public.delete_manual_treasury_transaction(uuid) to authenticated;
revoke all on function public.create_treasury_transfer(uuid,text,text,numeric,numeric,text,text,timestamptz) from public, anon;
grant execute on function public.create_treasury_transfer(uuid,text,text,numeric,numeric,text,text,timestamptz) to authenticated;
revoke all on function public.delete_treasury_transfer(uuid) from public, anon;
grant execute on function public.delete_treasury_transfer(uuid) to authenticated;
revoke all on function public.delete_treasury_transaction(uuid) from public, anon;
grant execute on function public.delete_treasury_transaction(uuid) to authenticated;

drop trigger if exists audit_treasury_transactions on public.treasury_transactions;
create trigger audit_treasury_transactions
after insert or update or delete on public.treasury_transactions
for each row execute function public.audit_row_change();

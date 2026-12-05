-- Payment vouchers: numbering, account linkage, lifecycle, and RPC-only writes.

create sequence if not exists public.payment_voucher_number_seq;

alter table public.payment_vouchers
  add column if not exists voucher_number bigint,
  add column if not exists account_id text,
  add column if not exists payment_id uuid references public.payments(id) on delete set null,
  add column if not exists status text not null default 'active',
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;

update public.payment_vouchers
set voucher_number = nextval('public.payment_voucher_number_seq')
where voucher_number is null;

alter table public.payment_vouchers
  alter column voucher_number set default nextval('public.payment_voucher_number_seq');

alter table public.payment_vouchers
  drop constraint if exists payment_vouchers_status_check;

alter table public.payment_vouchers
  add constraint payment_vouchers_status_check
  check (status in ('active', 'voided'));

create unique index if not exists payment_vouchers_user_number_uidx
  on public.payment_vouchers(user_id, voucher_number);

create unique index if not exists payment_vouchers_user_payment_uidx
  on public.payment_vouchers(user_id, payment_id)
  where payment_id is not null;

create index if not exists payment_vouchers_user_filter_idx
  on public.payment_vouchers(user_id, voucher_date desc, type, status);

drop policy if exists "Users can manage their own payment vouchers" on public.payment_vouchers;
drop policy if exists "Users read own payment vouchers" on public.payment_vouchers;

create policy "Users read own payment vouchers"
on public.payment_vouchers
for select to authenticated
using (auth.uid() = user_id);

revoke insert, update, delete on public.payment_vouchers from authenticated;
grant select on public.payment_vouchers to authenticated;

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
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'مبلغ السند يجب أن يكون أكبر من صفر';
  end if;
  if p_type not in ('receipt', 'payment') then
    raise exception 'نوع السند غير صحيح';
  end if;
  if p_customer_id is null and p_supplier_id is null then
    raise exception 'يجب اختيار جهة السند';
  end if;
  if p_customer_id is not null and p_supplier_id is not null then
    raise exception 'لا يمكن ربط السند بعميل ومورد معًا';
  end if;

  select * into v_existing
  from public.payment_vouchers
  where id = p_voucher_id
    and user_id = auth.uid();

  if found then
    return jsonb_build_object(
      'id', v_existing.id,
      'voucher_number', v_existing.voucher_number,
      'status', v_existing.status
    );
  end if;

  insert into public.payment_vouchers(
    id, user_id, customer_id, supplier_id, payment_id, amount, type,
    payment_method, account_id, description, voucher_date, status
  )
  values (
    p_voucher_id, auth.uid(), p_customer_id, p_supplier_id, p_payment_id,
    p_amount, p_type, coalesce(nullif(trim(p_payment_method), ''), 'cash'),
    p_account_id, nullif(trim(p_description), ''), coalesce(p_voucher_date, current_date), 'active'
  )
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'voucher_number', v_row.voucher_number,
    'status', v_row.status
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
  v_row public.payment_vouchers;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'مبلغ السند يجب أن يكون أكبر من صفر';
  end if;
  if p_type not in ('receipt', 'payment') then
    raise exception 'نوع السند غير صحيح';
  end if;
  if p_customer_id is null and p_supplier_id is null then
    raise exception 'يجب اختيار جهة السند';
  end if;
  if p_customer_id is not null and p_supplier_id is not null then
    raise exception 'لا يمكن ربط السند بعميل ومورد معًا';
  end if;

  update public.payment_vouchers
  set
    customer_id = p_customer_id,
    supplier_id = p_supplier_id,
    amount = p_amount,
    type = p_type,
    payment_method = coalesce(nullif(trim(p_payment_method), ''), 'cash'),
    account_id = p_account_id,
    description = nullif(trim(p_description), ''),
    voucher_date = coalesce(p_voucher_date, voucher_date)
  where id = p_voucher_id
    and user_id = auth.uid()
    and status = 'active'
  returning * into v_row;

  if not found then
    raise exception 'السند غير موجود أو ملغى';
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'voucher_number', v_row.voucher_number,
    'status', v_row.status
  );
end;
$$;

create or replace function public.void_payment_voucher(
  p_voucher_id uuid,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.payment_vouchers;
begin
  update public.payment_vouchers
  set
    status = 'voided',
    voided_at = now(),
    void_reason = nullif(trim(p_reason), '')
  where id = p_voucher_id
    and user_id = auth.uid()
    and status = 'active'
  returning * into v_row;

  if not found then
    raise exception 'السند غير موجود أو ملغى بالفعل';
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'voucher_number', v_row.voucher_number,
    'status', v_row.status
  );
end;
$$;

revoke all on function public.create_payment_voucher(uuid,uuid,uuid,uuid,numeric,text,text,text,text,date) from public, anon;
grant execute on function public.create_payment_voucher(uuid,uuid,uuid,uuid,numeric,text,text,text,text,date) to authenticated;
revoke all on function public.update_payment_voucher(uuid,uuid,uuid,numeric,text,text,text,text,date) from public, anon;
grant execute on function public.update_payment_voucher(uuid,uuid,uuid,numeric,text,text,text,text,date) to authenticated;
revoke all on function public.void_payment_voucher(uuid,text) from public, anon;
grant execute on function public.void_payment_voucher(uuid,text) to authenticated;

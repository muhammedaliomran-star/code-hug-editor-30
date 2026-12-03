-- Harden invoice payments: void history, atomic treasury movements,
-- direct-write protection, and linkage to receipt vouchers.

alter table public.payments
  add column if not exists voided boolean not null default false,
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;

alter table public.payment_vouchers
  add column if not exists payment_id uuid references public.payments(id) on delete set null;

create unique index if not exists payment_vouchers_user_payment_uidx
  on public.payment_vouchers(user_id, payment_id)
  where payment_id is not null;

create index if not exists payments_user_invoice_active_idx
  on public.payments(user_id, invoice_id, voided, paid_at desc);

-- Keep direct reads available to the authenticated owner, but force all
-- financial writes through the guarded RPCs below.
drop policy if exists "Users manage own payments" on public.payments;
drop policy if exists "Users read own payments" on public.payments;
create policy "Users read own payments" on public.payments
  for select to authenticated
  using (auth.uid() = user_id);

revoke insert, update, delete on public.payments from authenticated;
grant select on public.payments to authenticated;

create or replace function public.recalculate_invoice_paid(p_invoice_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invoice public.invoices;
  v_paid numeric;
begin
  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'الفاتورة غير موجودة أو غير مسموح';
  end if;

  select least(
    v_invoice.total,
    v_invoice.down_payment + coalesce(sum(p.amount), 0)
  )
  into v_paid
  from public.payments p
  where p.invoice_id = v_invoice.id
    and p.user_id = auth.uid()
    and not coalesce(p.voided, false);

  update public.invoices
  set
    paid = v_paid,
    status = case
      when v_paid >= total then 'paid'
      when status = 'paid' then 'pending'
      else status
    end,
    updated_at = now()
  where id = v_invoice.id
    and user_id = auth.uid();

  return v_paid;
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
  if p_voided or coalesce(p_payment_method, 'cash') = 'none' then
    delete from public.treasury_transactions
    where id = p_payment_id
      and user_id = p_user_id
      and reference_number = 'invoice-payment:' || p_payment_id::text;
    return;
  end if;

  insert into public.treasury_transactions(
    id,
    user_id,
    to_account_id,
    type,
    amount,
    category,
    description,
    reference_number,
    created_at
  )
  values (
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
    amount = excluded.amount,
    category = excluded.category,
    description = excluded.description,
    reference_number = excluded.reference_number,
    created_at = excluded.created_at;
end;
$$;

create or replace function public.record_invoice_payment(
  p_invoice_id uuid,
  p_amount numeric,
  p_payment_id uuid default gen_random_uuid(),
  p_paid_at timestamptz default now(),
  p_payment_method text default 'cash',
  p_account_id text default null,
  p_reference_number text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invoice public.invoices;
  v_existing public.payments;
  v_paid numeric;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'مبلغ التحصيل يجب أن يكون أكبر من صفر';
  end if;

  select * into v_existing
  from public.payments
  where id = p_payment_id
    and user_id = auth.uid()
  for update;

  if found then
    if v_existing.invoice_id <> p_invoice_id
       or v_existing.amount <> p_amount then
      raise exception 'معرّف الدفعة مستخدم ببيانات مختلفة';
    end if;
    perform public.recalculate_invoice_paid(p_invoice_id);
    return jsonb_build_object(
      'payment_id', v_existing.id,
      'invoice_id', v_existing.invoice_id,
      'paid', (select paid from public.invoices where id = v_existing.invoice_id)
    );
  end if;

  select * into v_invoice
  from public.invoices
  where id = p_invoice_id
    and user_id = auth.uid()
  for update;

  if not found then
    raise exception 'الفاتورة غير موجودة أو غير مسموح';
  end if;
  if v_invoice.status = 'cancelled' then
    raise exception 'لا يمكن التحصيل من فاتورة ملغاة';
  end if;
  if p_amount > greatest(0, v_invoice.total - v_invoice.paid) then
    raise exception 'مبلغ التحصيل أكبر من المتبقي';
  end if;

  insert into public.payments(
    id, user_id, invoice_id, amount, paid_at,
    payment_method, account_id, reference_number
  )
  values (
    p_payment_id, auth.uid(), p_invoice_id, p_amount, p_paid_at,
    coalesce(nullif(trim(p_payment_method), ''), 'cash'),
    p_account_id,
    nullif(trim(p_reference_number), '')
  );

  perform public.sync_invoice_payment_treasury(
    p_payment_id,
    auth.uid(),
    p_invoice_id,
    p_amount,
    p_paid_at,
    coalesce(nullif(trim(p_payment_method), ''), 'cash'),
    p_account_id,
    false
  );

  v_paid := public.recalculate_invoice_paid(p_invoice_id);
  return jsonb_build_object(
    'payment_id', p_payment_id,
    'invoice_id', p_invoice_id,
    'paid', v_paid
  );
end;
$$;

create or replace function public.update_invoice_payment(
  p_payment_id uuid,
  p_amount numeric
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_invoice public.invoices;
  v_other numeric;
  v_paid numeric;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'مبلغ التحصيل يجب أن يكون أكبر من صفر';
  end if;

  select * into v_payment
  from public.payments
  where id = p_payment_id
    and user_id = auth.uid()
    and not coalesce(voided, false)
  for update;
  if not found then
    raise exception 'الدفعة غير موجودة أو ملغاة';
  end if;

  select * into v_invoice
  from public.invoices
  where id = v_payment.invoice_id
    and user_id = auth.uid()
  for update;
  if not found or v_invoice.status = 'cancelled' then
    raise exception 'الفاتورة غير موجودة أو غير قابلة للتحصيل';
  end if;

  select coalesce(sum(amount), 0)
  into v_other
  from public.payments
  where invoice_id = v_invoice.id
    and user_id = auth.uid()
    and id <> v_payment.id
    and not coalesce(voided, false);

  if p_amount > greatest(0, v_invoice.total - v_invoice.down_payment - v_other) then
    raise exception 'مبلغ التحصيل أكبر من المتبقي';
  end if;

  update public.payments
  set amount = p_amount, updated_at = now()
  where id = p_payment_id
    and user_id = auth.uid();

  perform public.sync_invoice_payment_treasury(
    v_payment.id,
    auth.uid(),
    v_payment.invoice_id,
    p_amount,
    v_payment.paid_at,
    v_payment.payment_method,
    v_payment.account_id,
    false
  );

  v_paid := public.recalculate_invoice_paid(v_invoice.id);
  return jsonb_build_object(
    'payment_id', p_payment_id,
    'invoice_id', v_invoice.id,
    'paid', v_paid
  );
end;
$$;

create or replace function public.void_invoice_payment(
  p_payment_id uuid,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_paid numeric;
begin
  select * into v_payment
  from public.payments
  where id = p_payment_id
    and user_id = auth.uid()
  for update;
  if not found then
    raise exception 'الدفعة غير موجودة أو غير مسموح';
  end if;

  if not coalesce(v_payment.voided, false) then
    update public.payments
    set
      voided = true,
      voided_at = now(),
      void_reason = nullif(trim(p_reason), ''),
      updated_at = now()
    where id = p_payment_id
      and user_id = auth.uid();

    perform public.sync_invoice_payment_treasury(
      v_payment.id,
      auth.uid(),
      v_payment.invoice_id,
      v_payment.amount,
      v_payment.paid_at,
      v_payment.payment_method,
      v_payment.account_id,
      true
    );
  end if;

  v_paid := public.recalculate_invoice_paid(v_payment.invoice_id);
  return jsonb_build_object(
    'payment_id', p_payment_id,
    'invoice_id', v_payment.invoice_id,
    'paid', v_paid,
    'voided', true
  );
end;
$$;

create or replace function public.delete_invoice_payment(p_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.void_invoice_payment(p_payment_id, 'إلغاء دفعة قديمة');
end;
$$;

drop trigger if exists payments_recompute_paid on public.payments;
create or replace function public.trg_recompute_invoice_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.recalculate_invoice_paid(old.invoice_id);
    return old;
  end if;
  perform public.recalculate_invoice_paid(new.invoice_id);
  if tg_op = 'UPDATE' and old.invoice_id is distinct from new.invoice_id then
    perform public.recalculate_invoice_paid(old.invoice_id);
  end if;
  return new;
end;
$$;

create trigger payments_recompute_paid
after insert or update or delete on public.payments
for each row execute function public.trg_recompute_invoice_paid();

revoke all on function public.record_invoice_payment(uuid,numeric,uuid,timestamptz,text,text,text) from public, anon;
grant execute on function public.record_invoice_payment(uuid,numeric,uuid,timestamptz,text,text,text) to authenticated;
revoke all on function public.update_invoice_payment(uuid,numeric) from public, anon;
grant execute on function public.update_invoice_payment(uuid,numeric) to authenticated;
revoke all on function public.void_invoice_payment(uuid,text) from public, anon;
grant execute on function public.void_invoice_payment(uuid,text) to authenticated;
revoke all on function public.delete_invoice_payment(uuid) from public, anon;
grant execute on function public.delete_invoice_payment(uuid) to authenticated;
revoke all on function public.recalculate_invoice_paid(uuid) from public, anon;
grant execute on function public.recalculate_invoice_paid(uuid) to authenticated;
revoke all on function public.sync_invoice_payment_treasury(uuid,uuid,uuid,numeric,timestamptz,text,text,boolean) from public, anon;
revoke all on function public.sync_invoice_payment_treasury(uuid,uuid,uuid,numeric,timestamptz,text,text,boolean) from authenticated;

grant select on public.payment_vouchers to authenticated;

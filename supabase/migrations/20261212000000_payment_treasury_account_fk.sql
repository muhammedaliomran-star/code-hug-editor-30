-- Add a real database relationship for payment-voucher treasury accounts while
-- keeping account_id text for backwards compatibility with existing clients.

alter table public.payment_vouchers
  add column if not exists treasury_account_id uuid;

update public.payment_vouchers v
set treasury_account_id = a.id
from public.treasury_accounts a
where v.treasury_account_id is null
  and a.user_id = v.user_id
  and (a.id::text = v.account_id or a.local_key = v.account_id);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'payment_vouchers_treasury_account_fk'
      and conrelid = 'public.payment_vouchers'::regclass
  ) then
    alter table public.payment_vouchers
      add constraint payment_vouchers_treasury_account_fk
      foreign key (treasury_account_id)
      references public.treasury_accounts(id)
      on delete restrict;
  end if;
end;
$$;

create index if not exists payment_vouchers_user_treasury_account_idx
on public.payment_vouchers(user_id, treasury_account_id);

create or replace function public.set_payment_voucher_treasury_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(trim(coalesce(new.account_id, '')), '') is null then
    new.treasury_account_id := null;
    return new;
  end if;

  select a.id
  into new.treasury_account_id
  from public.treasury_accounts a
  where a.user_id = new.user_id
    and a.active
    and (a.id::text = new.account_id or a.local_key = new.account_id)
  limit 1;

  if new.treasury_account_id is null and new.account_id = 'acc-cash-main' then
    -- The default cashbox is a backwards-compatible virtual account when the
    -- user has not created a treasury_accounts row for it yet.
    return new;
  end if;

  if new.treasury_account_id is null then
    raise exception 'الخزينة أو الحساب غير موجود أو غير فعال';
  end if;

  return new;
end;
$$;

drop trigger if exists set_payment_voucher_treasury_account
on public.payment_vouchers;

create trigger set_payment_voucher_treasury_account
before insert or update of account_id, user_id
on public.payment_vouchers
for each row
execute function public.set_payment_voucher_treasury_account();

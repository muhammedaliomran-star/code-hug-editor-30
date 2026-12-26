-- Fix relation "new" does not exist in sync_customer_legacy_installment_paid_amount().
-- The live trigger function was using `select installment_id into v_installment_id from new/old`,
-- which treats NEW/OLD as tables instead of FOR EACH ROW record variables.

create or replace function public.sync_customer_legacy_installment_paid_amount()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_installment_id uuid;
begin
  if tg_op = 'DELETE' then
    v_installment_id := old.installment_id;
    if v_installment_id is null then
      return old;
    end if;
  else
    v_installment_id := new.installment_id;
  end if;

  update public.customer_legacy_installments l
  set paid_amount = coalesce((
    select sum(p.amount)
    from public.customer_legacy_installment_payments p
    where p.installment_id = v_installment_id
      and p.voided_at is null
  ), 0)
  where l.id = v_installment_id;

  if tg_op = 'UPDATE' and old.installment_id is distinct from new.installment_id and old.installment_id is not null then
    update public.customer_legacy_installments l
    set paid_amount = coalesce((
      select sum(p.amount)
      from public.customer_legacy_installment_payments p
      where p.installment_id = old.installment_id
        and p.voided_at is null
    ), 0)
    where l.id = old.installment_id;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_customer_legacy_installment_paid_amount() from public, anon, authenticated;

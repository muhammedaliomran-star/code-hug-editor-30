-- Store the paper-ledger profit percentage as profit over purchase cost.
-- This keeps the value aligned with the UI label "نسبة الربح على التكلفة".

update public.customer_legacy_paper_payment_items
set profit_percentage = case
  when purchase_total > 0
    then round((profit_amount::numeric / purchase_total) * 100, 2)
  else 0
end;

create or replace function public.set_paper_ledger_profit_percentage()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.profit_percentage := case
    when coalesce(new.purchase_total, 0) > 0
      then round((coalesce(new.profit_amount, 0)::numeric / new.purchase_total) * 100, 2)
    else 0
  end;
  return new;
end;
$$;

drop trigger if exists trg_set_paper_ledger_profit_percentage
  on public.customer_legacy_paper_payment_items;

create trigger trg_set_paper_ledger_profit_percentage
before insert or update of purchase_total, profit_amount, profit_percentage
on public.customer_legacy_paper_payment_items
for each row
execute function public.set_paper_ledger_profit_percentage();

revoke all on function public.set_paper_ledger_profit_percentage() from public, anon, authenticated;

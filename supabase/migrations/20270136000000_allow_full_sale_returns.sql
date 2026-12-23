-- A fully returned sale is intentionally zero-valued. Keep the protection for
-- ordinary invoices, but allow the return workflow to mark its invoice as
-- returned_full after all items have been returned.

create or replace function public.reject_zero_sale_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.total, 0) <= 0
     and coalesce(new.status, 'pending') not in ('cancelled', 'returned_full') then
    raise exception 'لا يمكن إنشاء فاتورة بدون أصناف أو بإجمالي صفر';
  end if;
  return new;
end;
$$;

drop trigger if exists reject_zero_sale_invoice_trigger on public.invoices;
create trigger reject_zero_sale_invoice_trigger
before insert or update of total, status on public.invoices
for each row execute function public.reject_zero_sale_invoice();

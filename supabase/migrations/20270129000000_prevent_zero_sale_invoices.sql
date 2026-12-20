-- Prevent an empty resumed sales draft from becoming a customer invoice.
-- Monetary values in invoices are stored in piasters; zero-value sales are
-- never valid and must not affect customer balances or invoice counters.

create or replace function public.reject_zero_sale_invoice()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.total, 0) <= 0 and coalesce(new.status, 'pending') <> 'cancelled' then
    raise exception 'لا يمكن إنشاء فاتورة بدون أصناف أو بإجمالي صفر';
  end if;
  return new;
end;
$$;

drop trigger if exists reject_zero_sale_invoice_trigger on public.invoices;
create trigger reject_zero_sale_invoice_trigger
before insert or update of total, status on public.invoices
for each row execute function public.reject_zero_sale_invoice();

-- Quarantine any invalid invoices created before this protection existed.
update public.invoices
set status = 'cancelled',
    deleted = true,
    deleted_at = coalesce(deleted_at, now()),
    delete_reason = coalesce(delete_reason, 'فاتورة صفرية ناتجة عن مسودة بلا أصناف'),
    updated_at = now()
where coalesce(total, 0) <= 0
  and coalesce(status, 'pending') <> 'cancelled';

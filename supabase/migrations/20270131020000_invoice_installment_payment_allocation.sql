-- Allow a payment to be explicitly allocated to a specific invoice installment
-- month instead of always being distributed to the oldest unpaid installment.

alter table public.payments
  add column if not exists installment_due_date date;

create or replace function public.record_invoice_payment_for_installment(
  p_invoice_id uuid,
  p_customer_id uuid,
  p_amount numeric,
  p_installment_due_date date,
  p_paid_at timestamptz default now(),
  p_payment_method text default 'cash',
  p_account_id text default null,
  p_description text default null,
  p_payment_id uuid default gen_random_uuid(),
  p_voucher_id uuid default gen_random_uuid()
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_result jsonb;
  v_invoice public.invoices;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if p_installment_due_date is null then raise exception 'شهر القسط مطلوب'; end if;

  select * into v_invoice
    from public.invoices
   where id = p_invoice_id and customer_id = p_customer_id and user_id = auth.uid();
  if not found then raise exception 'الفاتورة غير موجودة أو لا تخص العميل'; end if;
  if v_invoice.status = 'cancelled' then raise exception 'لا يمكن التحصيل من فاتورة ملغاة'; end if;
  if v_invoice.monthly_installment <= 0 then raise exception 'الفاتورة ليست بنظام الأقساط'; end if;
  if p_installment_due_date < coalesce(v_invoice.first_due_date, v_invoice.date, v_invoice.created_at::date) then
    raise exception 'تاريخ القسط المحدد غير تابع للفواتير';
  end if;

  v_result := public.record_invoice_payment_with_voucher(
    p_invoice_id, p_customer_id, p_amount, p_paid_at, p_payment_method,
    p_account_id, p_description, p_payment_id, p_voucher_id
  );

  update public.payments
     set installment_due_date = p_installment_due_date, updated_at = now()
   where id = (v_result->>'payment_id')::uuid and user_id = auth.uid();

  return v_result;
end;
$$;

revoke all on function public.record_invoice_payment_for_installment(uuid,uuid,numeric,date,timestamptz,text,text,text,uuid,uuid) from public, anon;
grant execute on function public.record_invoice_payment_for_installment(uuid,uuid,numeric,date,timestamptz,text,text,text,uuid,uuid) to authenticated;

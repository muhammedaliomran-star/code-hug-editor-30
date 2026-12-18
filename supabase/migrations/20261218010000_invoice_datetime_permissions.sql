-- Invoice issue date/time and server-side authorization.
-- Historical issue dates are restricted to owners and managers.

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS internal_note text;

UPDATE public.invoices
SET date = created_at
WHERE date IS NULL;

ALTER TABLE public.invoices
  ALTER COLUMN date SET DEFAULT now();

CREATE OR REPLACE FUNCTION public.create_sale_with_workflow_v5(
  p_customer_id uuid,
  p_total numeric,
  p_down_payment numeric,
  p_monthly_installment numeric,
  p_first_due_date date,
  p_notes text,
  p_discount_pct numeric,
  p_discount_amount numeric,
  p_tax_pct numeric,
  p_tax_amount numeric,
  p_status text,
  p_paid numeric,
  p_items jsonb,
  p_invoice_id uuid,
  p_down_payment_method text DEFAULT 'cash',
  p_down_payment_account_id text DEFAULT NULL,
  p_down_payment_reference text DEFAULT NULL,
  p_split_cash_amount numeric DEFAULT 0,
  p_split_electronic_amount numeric DEFAULT 0,
  p_split_electronic_method text DEFAULT NULL,
  p_shipment jsonb DEFAULT NULL,
  p_branch_id uuid DEFAULT NULL,
  p_cashier_id uuid DEFAULT NULL,
  p_source text DEFAULT 'pos',
  p_external_order_number text DEFAULT NULL,
  p_invoice_at timestamptz DEFAULT now(),
  p_internal_note text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice_id uuid;
  v_invoice_at timestamptz := COALESCE(p_invoice_at, now());
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF v_invoice_at > now() THEN
    RAISE EXCEPTION 'لا يمكن إصدار فاتورة بتاريخ أو وقت مستقبلي';
  END IF;

  IF v_invoice_at::date < current_date
     AND NOT (
       public.has_role(v_user, 'owner'::public.app_role)
       OR public.has_role(v_user, 'manager'::public.app_role)
     ) THEN
    RAISE EXCEPTION 'إصدار فاتورة بتاريخ سابق يحتاج صلاحية المدير';
  END IF;

  v_invoice_id := public.create_sale_with_workflow_v3(
    p_customer_id, p_total, p_down_payment, p_monthly_installment,
    p_first_due_date, p_notes, p_discount_pct, p_discount_amount,
    p_tax_pct, p_tax_amount, p_status, p_paid, p_items, p_invoice_id,
    p_down_payment_method, p_down_payment_account_id, p_down_payment_reference,
    p_split_cash_amount, p_split_electronic_amount, p_split_electronic_method,
    p_shipment, p_branch_id, p_cashier_id, p_source, p_external_order_number
  );

  UPDATE public.invoices
  SET date = v_invoice_at,
      internal_note = NULLIF(BTRIM(p_internal_note), '')
  WHERE id = v_invoice_id AND user_id = v_user;

  RETURN v_invoice_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_sale_invoice_internal_note(
  p_invoice_id uuid,
  p_internal_note text
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  UPDATE public.invoices
  SET internal_note = NULLIF(BTRIM(p_internal_note), '')
  WHERE id = p_invoice_id AND user_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الفاتورة غير موجودة أو غير مسموح بتعديلها';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_sale_invoice_datetime(
  p_invoice_id uuid,
  p_invoice_at timestamptz
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_invoice_at timestamptz := COALESCE(p_invoice_at, now());
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF v_invoice_at > now() THEN
    RAISE EXCEPTION 'لا يمكن إصدار فاتورة بتاريخ أو وقت مستقبلي';
  END IF;
  IF v_invoice_at::date < current_date
     AND NOT (
       public.has_role(v_user, 'owner'::public.app_role)
       OR public.has_role(v_user, 'manager'::public.app_role)
     ) THEN
    RAISE EXCEPTION 'تعديل تاريخ فاتورة سابقة يحتاج صلاحية المدير';
  END IF;

  UPDATE public.invoices
  SET date = v_invoice_at
  WHERE id = p_invoice_id AND user_id = v_user;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الفاتورة غير موجودة أو غير مسموح بتعديلها';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.create_sale_with_workflow_v5(
  uuid,numeric,numeric,numeric,date,text,numeric,numeric,numeric,numeric,
  text,numeric,jsonb,uuid,text,text,text,numeric,numeric,text,jsonb,uuid,
  uuid,text,text,timestamptz,text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_sale_with_workflow_v5(
  uuid,numeric,numeric,numeric,date,text,numeric,numeric,numeric,numeric,
  text,numeric,jsonb,uuid,text,text,text,numeric,numeric,text,jsonb,uuid,
  uuid,text,text,timestamptz,text
) TO authenticated;

REVOKE ALL ON FUNCTION public.set_sale_invoice_datetime(uuid,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_sale_invoice_datetime(uuid,timestamptz) TO authenticated;

REVOKE ALL ON FUNCTION public.set_sale_invoice_internal_note(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_sale_invoice_internal_note(uuid,text) TO authenticated;

-- The old date-only RPCs must not remain an authorization bypass.
REVOKE ALL ON FUNCTION public.create_sale_with_workflow_v4(
  uuid,numeric,numeric,numeric,date,text,numeric,numeric,numeric,numeric,
  text,numeric,jsonb,uuid,text,text,text,numeric,numeric,text,jsonb,uuid,
  uuid,text,text,date
) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_sale_invoice_date(uuid,date) FROM PUBLIC, anon, authenticated;

-- Keep invoice down payments visible in the receipts/payments journal.
-- The invoice remains the source of truth for paid balance; this voucher is
-- the customer-facing treasury/journal representation of the same collection.

ALTER TABLE public.payment_vouchers
  ADD COLUMN IF NOT EXISTS invoice_id uuid REFERENCES public.invoices(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS payment_vouchers_user_invoice_idx
  ON public.payment_vouchers(user_id, invoice_id)
  WHERE invoice_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS payment_vouchers_invoice_downpayment_uidx
  ON public.payment_vouchers(user_id, invoice_id)
  WHERE invoice_id IS NOT NULL AND type = 'receipt' AND payment_id IS NULL;

CREATE OR REPLACE FUNCTION public.ensure_invoice_downpayment_voucher()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice public.invoices;
  v_voucher public.payment_vouchers;
  v_created jsonb;
  v_description text;
  v_date date;
  v_user uuid := auth.uid();
  v_amount numeric;
BEGIN
  IF v_user IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_invoice
  FROM public.invoices
  WHERE id = NEW.id AND user_id = v_user;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  v_amount := COALESCE(v_invoice.down_payment, 0);
  v_date := COALESCE(v_invoice.date, v_invoice.created_at, now())::date;
  v_description := 'مقدم فاتورة ' || COALESCE(v_invoice.invoice_number, '#' || left(v_invoice.id::text, 8));

  SELECT * INTO v_voucher
  FROM public.payment_vouchers
  WHERE user_id = v_user
    AND invoice_id = NEW.id
    AND type = 'receipt'
    AND payment_id IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_amount <= 0 OR v_invoice.deleted OR v_invoice.status = 'cancelled' THEN
    IF FOUND AND v_voucher.status = 'active' THEN
      PERFORM public.void_payment_voucher(v_voucher.id, 'إلغاء مقدم الفاتورة');
    END IF;
    RETURN NEW;
  END IF;

  IF FOUND THEN
    -- An edited invoice changes only the difference in the treasury journal.
    PERFORM public.update_payment_voucher(
      v_voucher.id,
      v_invoice.customer_id,
      NULL,
      v_amount,
      'receipt',
      COALESCE(v_invoice.down_payment_method, 'cash'),
      COALESCE(v_invoice.down_payment_account_id, 'acc-cash-main'),
      v_description,
      v_date
    );
    RETURN NEW;
  END IF;

  v_created := public.create_payment_voucher(
    gen_random_uuid(),
    v_invoice.customer_id,
    NULL,
    NULL,
    v_amount,
    'receipt',
    COALESCE(v_invoice.down_payment_method, 'cash'),
    COALESCE(v_invoice.down_payment_account_id, 'acc-cash-main'),
    v_description,
    v_date
  );

  UPDATE public.payment_vouchers
  SET invoice_id = NEW.id
  WHERE id = (v_created->>'id')::uuid
    AND user_id = v_user;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_invoice_downpayment_voucher() FROM PUBLIC, anon;

DROP TRIGGER IF EXISTS trg_invoice_downpayment_voucher ON public.invoices;
CREATE TRIGGER trg_invoice_downpayment_voucher
AFTER INSERT OR UPDATE OF down_payment, down_payment_method,
  down_payment_account_id, invoice_number, date, status, deleted
ON public.invoices
FOR EACH ROW
EXECUTE FUNCTION public.ensure_invoice_downpayment_voucher();

-- Repair invoices created before this bridge existed. The description/date
-- guard avoids duplicating a manually entered receipt already representing
-- the same down payment.
DO $$
DECLARE
  v_invoice record;
  v_voucher_id uuid;
  v_description text;
  v_date date;
BEGIN
  FOR v_invoice IN
    SELECT i.*
    FROM public.invoices i
    WHERE COALESCE(i.down_payment, 0) > 0
      AND NOT COALESCE(i.deleted, false)
      AND i.status <> 'cancelled'
      AND NOT EXISTS (
        SELECT 1
        FROM public.payment_vouchers pv
        WHERE pv.user_id = i.user_id
          AND pv.invoice_id = i.id
          AND pv.type = 'receipt'
          AND pv.payment_id IS NULL
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.payment_vouchers pv
        WHERE pv.user_id = i.user_id
          AND pv.customer_id = i.customer_id
          AND pv.type = 'receipt'
          AND pv.status = 'active'
          AND pv.amount = i.down_payment
          AND pv.voucher_date = COALESCE(i.date, i.created_at)::date
          AND pv.description ILIKE 'مقدم%فاتورة%'
      )
  LOOP
    v_voucher_id := gen_random_uuid();
    v_date := COALESCE(v_invoice.date, v_invoice.created_at, now())::date;
    v_description := 'مقدم فاتورة ' || COALESCE(v_invoice.invoice_number, '#' || left(v_invoice.id::text, 8));

    INSERT INTO public.payment_vouchers(
      id, user_id, customer_id, amount, type, payment_method, account_id,
      description, voucher_date, status, invoice_id, created_by
    ) VALUES (
      v_voucher_id, v_invoice.user_id, v_invoice.customer_id,
      v_invoice.down_payment, 'receipt',
      COALESCE(v_invoice.down_payment_method, 'cash'),
      COALESCE(v_invoice.down_payment_account_id, 'acc-cash-main'),
      v_description, v_date, 'active', v_invoice.id, v_invoice.user_id
    );

    INSERT INTO public.treasury_transactions(
      id, user_id, from_account_id, to_account_id, type, amount, category,
      description, reference_number, created_at
    ) VALUES (
      v_voucher_id, v_invoice.user_id, NULL,
      COALESCE(v_invoice.down_payment_account_id, 'acc-cash-main'),
      'manual_in', ROUND(v_invoice.down_payment / 100.0, 2),
      'مقدم فاتورة', v_description,
      'payment-voucher:' || v_voucher_id::text,
      COALESCE(v_invoice.date, v_invoice.created_at, now())
    ) ON CONFLICT (id) DO NOTHING;
  END LOOP;
END;
$$;

GRANT SELECT ON public.payment_vouchers TO authenticated;

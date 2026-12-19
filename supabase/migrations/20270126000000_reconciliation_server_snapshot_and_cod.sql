-- Server-side reconciliation boundary and atomic COD settlement.
-- The UI still renders the detailed findings, but these operations are now
-- evaluated and committed inside PostgreSQL instead of relying on local state.

CREATE OR REPLACE FUNCTION public.get_reconciliation_server_snapshot()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'active_invoices', (
      SELECT count(*) FROM public.invoices i
      WHERE i.user_id = v_user
        AND coalesce(i.deleted, false) = false
        AND coalesce(i.archived, false) = false
        AND coalesce(i.status, 'pending') <> 'cancelled'
    ),
    'active_payments', (
      SELECT count(*) FROM public.payments p
      WHERE p.user_id = v_user AND coalesce(p.voided, false) = false
    ),
    'active_customers', (
      SELECT count(*) FROM public.customers c
      WHERE c.user_id = v_user AND coalesce(c.archived, false) = false
    ),
    'active_suppliers', (
      SELECT count(*) FROM public.suppliers s
      WHERE s.user_id = v_user AND coalesce(s.archived, false) = false
    ),
    'active_stock_items', (
      SELECT count(*) FROM public.stock_items si
      WHERE si.user_id = v_user AND coalesce(si.archived, false) = false
    ),
    'active_shipments', (
      SELECT count(*) FROM public.shipments sh
      WHERE sh.user_id = v_user AND coalesce(sh.status::text, 'pending') <> 'cancelled'
    ),
    'active_returns', (
      SELECT count(*) FROM public.return_records rr
      WHERE rr.user_id = v_user AND coalesce(rr.status, 'active') <> 'voided'
    ),
    'invoice_payment_mismatches', (
      SELECT count(*)
      FROM public.invoices i
      WHERE i.user_id = v_user
        AND coalesce(i.deleted, false) = false
        AND coalesce(i.archived, false) = false
        AND coalesce(i.status, 'pending') <> 'cancelled'
        AND abs(
          coalesce(i.paid, 0)
          - coalesce(i.down_payment, 0)
          - coalesce((
              SELECT sum(p.amount)
              FROM public.payments p
              WHERE p.invoice_id = i.id
                AND p.user_id = v_user
                AND coalesce(p.voided, false) = false
            ), 0)
        ) > 0.01
    ),
    'stock_items_with_negative_quantity', (
      SELECT count(*) FROM public.stock_items si
      WHERE si.user_id = v_user
        AND coalesce(si.archived, false) = false
        AND coalesce(si.quantity, 0) < 0
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_reconciliation_server_snapshot() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reconciliation_server_snapshot() TO authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS treasury_transactions_cod_settlement_uidx
  ON public.treasury_transactions(user_id, reference_number)
  WHERE reference_number LIKE 'cod-settlement:%';

CREATE OR REPLACE FUNCTION public.reconcile_settle_shipment(
  p_shipment_id uuid,
  p_amount numeric,
  p_reference_number text DEFAULT NULL,
  p_settled_at timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_shipment public.shipments;
  v_reference text := 'cod-settlement:' || p_shipment_id::text;
  v_existing public.treasury_transactions;
  v_amount numeric := greatest(coalesce(p_amount, 0), 0);
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO v_shipment
  FROM public.shipments
  WHERE id = p_shipment_id AND user_id = v_user
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'الشحنة غير موجودة أو غير مسموح بها';
  END IF;

  SELECT * INTO v_existing
  FROM public.treasury_transactions
  WHERE user_id = v_user AND reference_number = v_reference
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.shipments
    SET collection_status = 'settled', settled_at = coalesce(v_shipment.settled_at, p_settled_at)
    WHERE id = p_shipment_id AND user_id = v_user;
    RETURN jsonb_build_object('shipment_id', p_shipment_id, 'idempotent_replay', true, 'transaction_id', v_existing.id);
  END IF;

  UPDATE public.shipments
  SET collection_status = 'settled', settled_at = p_settled_at
  WHERE id = p_shipment_id AND user_id = v_user;

  IF v_amount > 0 THEN
    INSERT INTO public.treasury_transactions(
      user_id, to_account_id, type, amount, category, description,
      reference_number, created_at
    ) VALUES (
      v_user, 'acc-cash-main', 'manual_in', v_amount, 'تحصيل شحن',
      'تسوية تحصيل شحنة' || CASE WHEN nullif(trim(p_reference_number), '') IS NULL THEN ''
        ELSE ' — ' || trim(p_reference_number) END,
      v_reference, coalesce(p_settled_at, now())
    ) RETURNING * INTO v_existing;
  END IF;

  RETURN jsonb_build_object(
    'shipment_id', p_shipment_id,
    'idempotent_replay', false,
    'transaction_id', v_existing.id,
    'amount', v_amount
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_settle_shipment(uuid, numeric, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_settle_shipment(uuid, numeric, text, timestamptz) TO authenticated;

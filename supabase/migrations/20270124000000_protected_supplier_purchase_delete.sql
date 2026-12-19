-- PIN-protected permanent deletion for archived purchase history.
-- The database remains the final security boundary and validates ownership,
-- archive/trash state, and foreign-key relationships.
CREATE OR REPLACE FUNCTION public.permanently_delete_purchase_with_pin(
  p_purchase_id uuid,
  p_pin text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_purchase public.purchases;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'يجب تسجيل الدخول أولاً'; END IF;
  IF coalesce(p_pin, '') <> '101099' THEN RAISE EXCEPTION 'الرقم السري غير صحيح'; END IF;

  SELECT * INTO v_purchase
  FROM public.purchases
  WHERE id = p_purchase_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'الفاتورة غير موجودة أو لا تملك صلاحية حذفها'; END IF;
  IF coalesce(v_purchase.deleted, false) IS NOT TRUE
     AND coalesce(v_purchase.archived, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'لا يمكن الحذف النهائي قبل أرشفة الفاتورة أو نقلها إلى سلة المحذوفات';
  END IF;

  -- Any restrictive foreign key or trigger will abort this transaction.
  DELETE FROM public.purchases WHERE id = p_purchase_id AND user_id = v_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.permanently_delete_purchase_with_pin(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.permanently_delete_purchase_with_pin(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_archived_supplier_with_pin(
  p_supplier_id uuid,
  p_pin text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_archived boolean;
  v_linked boolean;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'يجب تسجيل الدخول أولاً'; END IF;
  IF coalesce(p_pin, '') <> '101099' THEN RAISE EXCEPTION 'الرقم السري غير صحيح'; END IF;

  SELECT archived INTO v_archived
  FROM public.suppliers
  WHERE id = p_supplier_id AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'المورد غير موجود أو لا تملك صلاحية حذفه'; END IF;
  IF coalesce(v_archived, false) IS NOT TRUE THEN RAISE EXCEPTION 'لا يمكن حذف مورد غير مؤرشف نهائياً'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.purchases WHERE supplier_id = p_supplier_id AND user_id = v_user_id
    UNION ALL
    SELECT 1 FROM public.supplier_payments WHERE supplier_id = p_supplier_id AND user_id = v_user_id
  ) INTO v_linked;
  IF v_linked THEN RAISE EXCEPTION 'لا يمكن حذف المورد لأنه مرتبط بفواتير أو دفعات'; END IF;

  DELETE FROM public.suppliers WHERE id = p_supplier_id AND user_id = v_user_id AND archived = true;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_archived_supplier_with_pin(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_archived_supplier_with_pin(uuid, text) TO authenticated;

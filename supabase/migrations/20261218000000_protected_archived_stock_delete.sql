-- Permanently delete an archived stock item only after a deliberate PIN check.
-- The PIN is kept server-side so the client cannot bypass the protection.

CREATE OR REPLACE FUNCTION public.delete_archived_stock_item_with_pin(
  p_stock_item_id uuid,
  p_pin text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_archived boolean;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'يجب تسجيل الدخول أولاً';
  END IF;

  IF coalesce(p_pin, '') <> '101099' THEN
    RAISE EXCEPTION 'الرقم السري غير صحيح';
  END IF;

  SELECT archived
    INTO v_archived
  FROM public.stock_items
  WHERE id = p_stock_item_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'المنتج غير موجود أو لا تملك صلاحية حذفه';
  END IF;

  IF coalesce(v_archived, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'لا يمكن حذف منتج غير مؤرشف نهائياً';
  END IF;

  -- Foreign-key restrictions intentionally protect invoices, purchases,
  -- storefront products, and other historical records from accidental loss.
  DELETE FROM public.stock_items
  WHERE id = p_stock_item_id
    AND user_id = v_user_id
    AND archived = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'تعذر حذف المنتج';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_archived_stock_item_with_pin(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_archived_stock_item_with_pin(uuid, text) TO authenticated;

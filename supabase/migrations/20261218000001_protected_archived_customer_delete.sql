-- Customer archive and PIN-protected permanent deletion.
-- Archived customers stay out of the normal customer lists while their
-- financial history remains intact.

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS customers_user_archived_idx
  ON public.customers(user_id, archived, created_at DESC);

CREATE OR REPLACE FUNCTION public.delete_archived_customer_with_pin(
  p_customer_id uuid,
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
  FROM public.customers
  WHERE id = p_customer_id
    AND user_id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'العميل غير موجود أو لا تملك صلاحية حذفه';
  END IF;

  IF coalesce(v_archived, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'لا يمكن حذف عميل غير مؤرشف نهائياً';
  END IF;

  -- Foreign-key restrictions intentionally protect invoices, payments,
  -- paper-ledger history, and other financial records.
  DELETE FROM public.customers
  WHERE id = p_customer_id
    AND user_id = v_user_id
    AND archived = true;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'تعذر حذف العميل';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_archived_customer_with_pin(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_archived_customer_with_pin(uuid, text) TO authenticated;

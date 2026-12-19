-- Unified, paginated and immutable audit trail.

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS operation_id uuid,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'application',
  ADD COLUMN IF NOT EXISTS sync_status text NOT NULL DEFAULT 'synced';

ALTER TABLE public.audit_events
  ADD COLUMN IF NOT EXISTS operation_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_source_ck') THEN
    ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_source_ck
      CHECK (source IN ('application', 'offline', 'database'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'audit_logs_sync_status_ck') THEN
    ALTER TABLE public.audit_logs ADD CONSTRAINT audit_logs_sync_status_ck
      CHECK (sync_status IN ('pending', 'synced', 'failed'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS audit_logs_operation_idx
  ON public.audit_logs (user_id, operation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_events_operation_idx
  ON public.audit_events (user_id, operation_id, created_at DESC);

-- Add row-level audit triggers for financial tables that were not included in
-- the original trigger list. The existence guard keeps this migration safe on
-- installations that do not enable an optional module.
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'invoices',
    'invoice_items',
    'payments',
    'purchases',
    'purchase_items',
    'supplier_payments',
    'invoice_installments',
    'treasury_transactions',
    'stock_items',
    'stock_adjustments',
    'treasury_accounts',
    'branch_stock',
    'cashier_shifts'
  ] LOOP
    IF to_regclass('public.' || v_table) IS NOT NULL THEN
      EXECUTE format('alter table public.%I add column if not exists operation_id uuid', v_table);
      EXECUTE format('drop trigger if exists audit_%I on public.%I', v_table, v_table);
      EXECUTE format(
        'create trigger audit_%I after insert or update or delete on public.%I for each row execute function public.audit_row_change()',
        v_table, v_table
      );
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_before jsonb := CASE WHEN tg_op IN ('UPDATE', 'DELETE') THEN to_jsonb(old) ELSE NULL END;
  v_after jsonb := CASE WHEN tg_op IN ('INSERT', 'UPDATE') THEN to_jsonb(new) ELSE NULL END;
  v_user uuid := coalesce((v_after->>'user_id')::uuid, (v_before->>'user_id')::uuid, auth.uid());
  v_record_id uuid := coalesce((v_after->>'id')::uuid, (v_before->>'id')::uuid);
  v_order_id uuid := coalesce((v_after->>'order_id')::uuid, (v_before->>'order_id')::uuid);
  v_reason text := coalesce(v_after->>'reason', v_after->>'status_reason', v_after->>'notes', v_before->>'reason', v_before->>'status_reason', v_before->>'notes');
  v_operation_id uuid := coalesce(
    (v_after->>'operation_id')::uuid,
    (v_before->>'operation_id')::uuid,
    (v_after->>'invoice_id')::uuid,
    (v_before->>'invoice_id')::uuid,
    (v_after->>'purchase_id')::uuid,
    (v_before->>'purchase_id')::uuid,
    nullif(current_setting('app.operation_id', true), '')::uuid
  );
BEGIN
  IF v_user IS NULL THEN
    IF tg_op = 'DELETE' THEN RETURN old; END IF;
    RETURN new;
  END IF;

  IF tg_table_name = 'store_orders' THEN
    v_order_id := v_record_id;
  END IF;

  INSERT INTO public.audit_events (
    user_id, actor_user_id, operation, record_type, record_id,
    before_data, after_data, reason, order_id, operation_id
  ) VALUES (
    v_user, auth.uid(), lower(tg_op), tg_table_name, v_record_id,
    v_before, v_after, v_reason, v_order_id, v_operation_id
  );

  IF tg_op = 'DELETE' THEN RETURN old; END IF;
  RETURN new;
END;
$$;

-- Audit records are append-only. Even service-role clients cannot mutate them
-- accidentally unless they explicitly disable this trigger during maintenance.
CREATE OR REPLACE FUNCTION public.prevent_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Audit records are immutable';
END;
$$;

DROP TRIGGER IF EXISTS prevent_audit_logs_mutation ON public.audit_logs;
CREATE TRIGGER prevent_audit_logs_mutation
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation();

DROP TRIGGER IF EXISTS prevent_audit_events_mutation ON public.audit_events;
CREATE TRIGGER prevent_audit_events_mutation
  BEFORE UPDATE OR DELETE ON public.audit_events
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_mutation();

CREATE OR REPLACE FUNCTION public.get_audit_trail_page(
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 50,
  p_search text DEFAULT NULL,
  p_module text DEFAULT NULL,
  p_severity text DEFAULT NULL,
  p_staff text DEFAULT NULL,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL
)
RETURNS TABLE (
  id text,
  event_at timestamptz,
  source text,
  sync_status text,
  action text,
  module text,
  severity text,
  staff_id text,
  staff_name text,
  staff_role text,
  branch_name text,
  entity_id text,
  entity_name text,
  title text,
  details text,
  old_value text,
  new_value text,
  ip_address text,
  operation_id uuid,
  total_count bigint
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
WITH unified AS (
  SELECT
    l.id::text,
    l.created_at AS event_at,
    coalesce(l.source, 'application') AS source,
    coalesce(l.sync_status, 'synced') AS sync_status,
    l.action,
    l.module,
    l.severity,
    l.staff_id,
    l.staff_name,
    l.staff_role,
    l.branch_name,
    l.entity_id,
    l.entity_name,
    l.title,
    l.details,
    l.old_value,
    l.new_value,
    l.ip_address,
    l.operation_id
  FROM public.audit_logs l
  WHERE l.user_id = auth.uid()

  UNION ALL

  SELECT
    e.id::text,
    e.created_at AS event_at,
    'database'::text AS source,
    'synced'::text AS sync_status,
    upper(e.operation) AS action,
    CASE
      WHEN e.record_type IN ('invoices', 'invoice_items') THEN 'invoices'
      WHEN e.record_type IN ('payments', 'payment_vouchers', 'invoice_installments') THEN 'payments'
      WHEN e.record_type IN ('purchases', 'purchase_items', 'supplier_payments', 'suppliers') THEN 'expenses'
      WHEN e.record_type IN ('stock_items', 'stock_adjustments', 'branch_stock') THEN 'inventory'
      WHEN e.record_type IN ('return_records', 'return_items') THEN 'returns'
      ELSE 'settings'
    END AS module,
    CASE
      WHEN e.operation = 'delete' THEN 'critical'
      WHEN e.operation = 'update' THEN 'warning'
      ELSE 'info'
    END AS severity,
    e.actor_user_id::text AS staff_id,
    coalesce(sm.name, 'تغيير مباشر في قاعدة البيانات')::text AS staff_name,
    coalesce(sm.role, 'system')::text AS staff_role,
    sm.branch_name::text AS branch_name,
    e.record_id::text AS entity_id,
    coalesce(
      e.after_data->>'name', e.before_data->>'name',
      e.after_data->>'customer_name', e.before_data->>'customer_name',
      e.after_data->>'supplier_name', e.before_data->>'supplier_name'
    ) AS entity_name,
    (upper(e.operation) || ' — ' || e.record_type) AS title,
    e.reason AS details,
    CASE WHEN e.before_data IS NULL THEN NULL ELSE e.before_data::text END AS old_value,
    CASE WHEN e.after_data IS NULL THEN NULL ELSE e.after_data::text END AS new_value,
    NULL::text AS ip_address,
    e.operation_id
  FROM public.audit_events e
  LEFT JOIN public.staff_members sm
    ON sm.user_id = e.actor_user_id
   AND sm.user_id = auth.uid()
  WHERE e.user_id = auth.uid()
), filtered AS (
  SELECT u.*
  FROM unified u
  WHERE (nullif(trim(p_search), '') IS NULL OR
    concat_ws(' ', u.title, u.details, u.staff_name, u.entity_name, u.entity_id) ILIKE '%' || trim(p_search) || '%')
    AND (nullif(trim(p_module), '') IS NULL OR p_module = 'all' OR u.module = p_module)
    AND (nullif(trim(p_severity), '') IS NULL OR p_severity = 'all' OR u.severity = p_severity)
    AND (nullif(trim(p_staff), '') IS NULL OR p_staff = 'all' OR u.staff_name = p_staff OR u.staff_id = p_staff)
    AND (p_from IS NULL OR u.event_at >= p_from)
    AND (p_to IS NULL OR u.event_at < p_to)
)
SELECT f.*, count(*) OVER () AS total_count
FROM filtered f
ORDER BY f.event_at DESC, f.id DESC
LIMIT greatest(1, least(coalesce(p_page_size, 50), 200))
OFFSET greatest(0, coalesce(p_page - 1, 0)) * greatest(1, least(coalesce(p_page_size, 50), 200));
$$;

CREATE OR REPLACE FUNCTION public.get_audit_trail_stats()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
WITH unified AS (
  SELECT user_id, created_at, severity, staff_name FROM public.audit_logs
  WHERE user_id = auth.uid()
  UNION ALL
  SELECT audit_events.user_id, audit_events.created_at,
    CASE WHEN audit_events.operation = 'delete' THEN 'critical' WHEN audit_events.operation = 'update' THEN 'warning' ELSE 'info' END,
    coalesce(sm.name, 'تغيير مباشر في قاعدة البيانات')
  FROM public.audit_events AS audit_events
  LEFT JOIN public.staff_members sm
    ON sm.user_id = audit_events.actor_user_id
   AND sm.user_id = auth.uid()
  WHERE audit_events.user_id = auth.uid()
)
SELECT jsonb_build_object(
  'total', count(*),
  'today_count', count(*) FILTER (WHERE created_at >= date_trunc('day', now())),
  'warning_count', count(*) FILTER (WHERE severity IN ('warning', 'danger', 'critical')),
  'staff_count', count(DISTINCT staff_name)
)
FROM unified;
$$;

REVOKE ALL ON FUNCTION public.get_audit_trail_page(integer, integer, text, text, text, text, timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_audit_trail_page(integer, integer, text, text, text, text, timestamptz, timestamptz) TO authenticated;
REVOKE ALL ON FUNCTION public.get_audit_trail_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_audit_trail_stats() TO authenticated;

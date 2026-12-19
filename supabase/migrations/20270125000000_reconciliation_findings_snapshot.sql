-- Preserve the exact result of each reconciliation run instead of storing only counters.
ALTER TABLE public.reconciliation_audit_runs
  ADD COLUMN IF NOT EXISTS findings jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS financial_integrity_score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS data_quality_score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS scanner_version text NOT NULL DEFAULT 'legacy';

CREATE INDEX IF NOT EXISTS reconciliation_audit_runs_scanner_idx
  ON public.reconciliation_audit_runs (user_id, scanner_version, created_at DESC);

-- Audit history is append-only for authenticated users. A financial control
-- record must not be deletable from the application after it is recorded.
DROP POLICY IF EXISTS "Users manage their own audit runs" ON public.reconciliation_audit_runs;
CREATE POLICY "Users read their own audit runs"
  ON public.reconciliation_audit_runs FOR SELECT TO authenticated
  USING (auth.uid() = user_id);
CREATE POLICY "Users append their own audit runs"
  ON public.reconciliation_audit_runs FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);
REVOKE UPDATE, DELETE ON public.reconciliation_audit_runs FROM authenticated;
GRANT SELECT, INSERT ON public.reconciliation_audit_runs TO authenticated;

-- Harden the smart collection module.
-- Promises and call logs already exist in the base sync migration; this migration
-- adds constraints/indexes and persists snoozed reminders in the cloud.

ALTER TABLE public.collection_promises
  DROP CONSTRAINT IF EXISTS collection_promises_status_check;

ALTER TABLE public.collection_promises
  ADD CONSTRAINT collection_promises_status_check
  CHECK (status IN ('pending', 'fulfilled', 'broken'));

CREATE UNIQUE INDEX IF NOT EXISTS collection_promises_user_invoice_uidx
  ON public.collection_promises (user_id, invoice_id);

CREATE INDEX IF NOT EXISTS collection_promises_user_date_idx
  ON public.collection_promises (user_id, promised_date, status);

CREATE INDEX IF NOT EXISTS collection_call_logs_user_invoice_date_idx
  ON public.collection_call_logs (user_id, invoice_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.collection_snoozes (
  id text PRIMARY KEY,
  user_id uuid NOT NULL,
  invoice_id text NOT NULL,
  snoozed_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.collection_snoozes TO authenticated;
ALTER TABLE public.collection_snoozes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own collection_snoozes" ON public.collection_snoozes;
CREATE POLICY "Users manage own collection_snoozes" ON public.collection_snoozes
  FOR ALL TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE UNIQUE INDEX IF NOT EXISTS collection_snoozes_user_invoice_uidx
  ON public.collection_snoozes (user_id, invoice_id);

CREATE INDEX IF NOT EXISTS collection_snoozes_expiry_idx
  ON public.collection_snoozes (user_id, snoozed_until);

-- Persistent read state for the smart reminder center.
-- Alerts remain visible while their underlying condition exists; only the
-- unread badge is reduced when the user reads them.

CREATE TABLE IF NOT EXISTS public.alert_read_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_key text NOT NULL,
  read_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, alert_key)
);

CREATE INDEX IF NOT EXISTS alert_read_states_user_read_idx
  ON public.alert_read_states (user_id, read_at DESC);

ALTER TABLE public.alert_read_states ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own alert states" ON public.alert_read_states;
CREATE POLICY "Users read own alert states"
  ON public.alert_read_states FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users write own alert states" ON public.alert_read_states;
CREATE POLICY "Users write own alert states"
  ON public.alert_read_states FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own alert states" ON public.alert_read_states;
CREATE POLICY "Users update own alert states"
  ON public.alert_read_states FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

GRANT SELECT, INSERT, UPDATE ON public.alert_read_states TO authenticated;

-- Preserve supplier history when a supplier is removed from the active list.
-- Purchases and supplier payments keep their foreign-key relationship.
ALTER TABLE public.suppliers
  ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS suppliers_user_archived_idx
  ON public.suppliers (user_id, archived, created_at DESC);

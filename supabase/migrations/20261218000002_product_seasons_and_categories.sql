-- Standardize product seasons and categories for the inventory screens.

ALTER TABLE public.stock_items
  ADD COLUMN IF NOT EXISTS season text;

UPDATE public.stock_items
SET category = CASE
  WHEN category IN ('رجالي عادي', 'رجالي خاص', 'حريمي عادي', 'حريمي خاص', 'أولادي', 'بناتي') THEN category
  WHEN position('خاص' IN coalesce(category, '')) > 0 THEN 'رجالي خاص'
  ELSE 'رجالي عادي'
END;

CREATE INDEX IF NOT EXISTS idx_stock_items_user_season
  ON public.stock_items (user_id, season);

CREATE INDEX IF NOT EXISTS idx_stock_items_user_category
  ON public.stock_items (user_id, category);

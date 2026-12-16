-- Store the cost breakdown used to calculate the effective unit cost.
-- Monetary values are stored in piasters; waste_pct is a percentage.

ALTER TABLE public.stock_items
  ADD COLUMN IF NOT EXISTS base_cost bigint,
  ADD COLUMN IF NOT EXISTS transport_cost bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rent_cost bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS waste_pct numeric(5, 2) NOT NULL DEFAULT 0;

UPDATE public.stock_items
SET base_cost = COALESCE(base_cost, last_unit_cost, 0)
WHERE base_cost IS NULL;

ALTER TABLE public.stock_items
  ALTER COLUMN base_cost SET DEFAULT 0,
  ALTER COLUMN base_cost SET NOT NULL;

ALTER TABLE public.stock_items
  DROP CONSTRAINT IF EXISTS stock_items_waste_pct_check;

ALTER TABLE public.stock_items
  ADD CONSTRAINT stock_items_waste_pct_check
  CHECK (waste_pct >= 0 AND waste_pct < 100);

COMMENT ON COLUMN public.stock_items.base_cost IS
  'Base purchase cost per unit before transport, rent, and waste.';
COMMENT ON COLUMN public.stock_items.transport_cost IS
  'Transport cost allocated to one unit, stored in piasters.';
COMMENT ON COLUMN public.stock_items.rent_cost IS
  'Rent or operating cost allocated to one unit, stored in piasters.';
COMMENT ON COLUMN public.stock_items.waste_pct IS
  'Expected waste percentage used to calculate effective unit cost.';

ALTER TABLE public.shop_settings
  ADD COLUMN IF NOT EXISTS product_barcode_prefix text NOT NULL DEFAULT '';

COMMENT ON COLUMN public.shop_settings.product_barcode_prefix IS
  'Default numeric prefix used when generating product barcodes.';

-- Normalize legacy free-text categories to the two supported choices.
UPDATE public.stock_items
SET category = CASE
  WHEN position('خاص' in COALESCE(category, '')) > 0 THEN 'خاص'
  ELSE 'عادي'
END;

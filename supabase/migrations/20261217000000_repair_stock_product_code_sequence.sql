-- Repair the product number sequence after older clients inserted product_code
-- explicitly from the UI. New inserts must use the database sequence only.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_class
    WHERE relname = 'stock_product_code_seq'
      AND relkind = 'S'
  ) THEN
    CREATE SEQUENCE public.stock_product_code_seq;
  END IF;
END $$;

ALTER TABLE public.stock_items
  ALTER COLUMN product_code SET DEFAULT nextval('public.stock_product_code_seq');

SELECT setval(
  'public.stock_product_code_seq',
  COALESCE((SELECT MAX(product_code) FROM public.stock_items), 0),
  true
);

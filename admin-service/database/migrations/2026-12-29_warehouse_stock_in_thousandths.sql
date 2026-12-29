-- A warehouse's count of a product took whole numbers only, so moving 0.5 kg to a shelf in another warehouse failed.
-- It keeps thousandths now, as shelves and stock do. Safe to run twice.
ALTER TABLE public.product_warehouses ALTER COLUMN stock_quantity TYPE numeric(14,3);

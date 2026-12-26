-- The lines of an order are written in one transaction, so now() gave them all the same moment and a list sorted by it
-- changed with every edit of a line. clock_timestamp() keeps them in the order they were written.
ALTER TABLE public.order_items ALTER COLUMN created_at SET DEFAULT clock_timestamp();

-- Marketplace orders now keep the marketplace's id in orders.external_order_id (our order number is our own).
-- Fill it for orders imported before that, and flag mock/test marketplace orders (TEST- ids) as is_test.
-- The columns and the unique index come from the schema files. Safe to run twice.

BEGIN;

UPDATE public.orders o
   SET external_order_id = m.external_order_id
  FROM (
    SELECT DISTINCT ON (channel, order_id) channel, order_id, external_order_id
      FROM public.marketplace_orders
     WHERE order_id IS NOT NULL
     ORDER BY channel, order_id, created_at
  ) m
 WHERE o.id = m.order_id
   AND o.source = m.channel
   AND o.external_order_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM public.orders x
      WHERE x.source = m.channel AND x.external_order_id = m.external_order_id
   );

UPDATE public.orders
   SET is_test = true
 WHERE is_test = false
   AND source IN ('amazon', 'flipkart', 'myntra', 'ajio')
   AND external_order_id LIKE 'TEST-%';

COMMIT;

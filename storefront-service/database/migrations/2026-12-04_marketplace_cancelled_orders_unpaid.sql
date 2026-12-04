-- Cancelled marketplace orders were left 'paid'; the store is never paid for one. Same value new cancellations get.
UPDATE public.orders SET payment_status = 'unpaid'
 WHERE payment_mode = 'marketplace' AND source IN ('amazon', 'flipkart', 'myntra', 'ajio')
   AND status = 'cancelled' AND payment_status = 'paid';

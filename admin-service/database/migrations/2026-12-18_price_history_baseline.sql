-- Starts product_price_history at today's prices; the track_product_prices triggers record every change after it.
-- Safe to re-run: a product whose current prices are already recorded gets no new row.
SELECT public.record_product_prices(id) FROM public.products;

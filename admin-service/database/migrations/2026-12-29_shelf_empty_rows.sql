-- Shelf rows that hold nothing: a plain product's row at 0 or below, left by code that kept emptied bins. They show as
-- entries that can be neither moved nor deleted. Every path deletes a row at 0 now, so this clears what is left once.
-- A row with a batch still at that shelf is kept: its batches say what is there, and the next batch sync rebuilds it.
-- Safe to run twice.

DELETE FROM public.shelf_stock ss
 WHERE ss.quantity <= 0
   AND NOT EXISTS (
     SELECT 1 FROM public.product_batches pb
      WHERE pb.location_id = ss.location_id
        AND pb.product_id = ss.product_id
        AND pb.variant_id IS NOT DISTINCT FROM ss.variant_id
        AND pb.sub_variant_id IS NOT DISTINCT FROM ss.sub_variant_id
        AND pb.quantity_remaining > 0);

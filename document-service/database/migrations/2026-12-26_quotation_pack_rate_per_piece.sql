-- A quotation made from a request kept its pack lines at the pack's price while every other quotation keeps the
-- piece's, so the invoice made from it multiplied by the pack a second time. These lines get the piece's price; what
-- they come to stays. Only where the line's amount says the rate was the pack's: a second run finds none.
UPDATE public.quotation_items
   SET rate = ROUND(rate / sold_unit_factor, 4),
       base_quantity = quantity * sold_unit_factor
 WHERE sold_unit_factor > 1
   AND amount > 0
   AND ABS(amount - quantity * rate * (1 - COALESCE(discount_pct, 0) / 100))
     < ABS(amount - quantity * sold_unit_factor * rate * (1 - COALESCE(discount_pct, 0) / 100));

-- An order made from a business buyer's quotation request now carries their account; the older ones name none. They get
-- it from the request, where the account still exists. Safe to run twice: an order that has an account keeps it.
DO $$
BEGIN
  -- updated_at is the day of a refund that names none, so it stays as it is.
  ALTER TABLE public.orders DISABLE TRIGGER update_orders_updated_at;

  UPDATE public.orders o SET user_id = r.user_id
    FROM public.quotations q
    JOIN public.business_rfqs r ON r.converted_quotation_id = q.id
    JOIN public.users u ON u.id = r.user_id
   WHERE q.converted_order_id = o.id AND o.user_id IS NULL;

  ALTER TABLE public.orders ENABLE TRIGGER update_orders_updated_at;
END
$$;

-- The day an order's money came in and how it was paid (orders.paid_at, paid_via; order_paid_day() in functions.sql) on a
-- database the schema diff brought up to date: the diff adds neither functions nor triggers. Then orders paid before get
-- what the store knows of it. Nothing known stays NULL: the invoice's day and the order's terms stand, as before. Same
-- definitions as the schema files; safe to run twice.

CREATE OR REPLACE FUNCTION public.order_paid_day() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.payment_status IS NULL OR NEW.payment_status NOT IN ('paid', 'refunded') THEN
    NEW.paid_at := NULL;
    NEW.paid_via := NULL;
  ELSIF NEW.payment_status = 'paid' AND NEW.paid_at IS NULL AND NEW.status IS DISTINCT FROM 'draft' AND NEW.payment_mode <> 'marketplace' THEN
    IF TG_OP = 'INSERT' THEN
      IF (NEW.source <> 'offline' OR NEW.status = 'processing') AND NEW.invoice_date IS NULL THEN
        NEW.paid_at := COALESCE(NEW.created_at, now());
      END IF;
    ELSIF COALESCE(OLD.payment_status, '') NOT IN ('paid', 'refunded') AND OLD.status IS DISTINCT FROM 'draft' THEN
      NEW.paid_at := now();
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'orders_paid_day' AND tgrelid = 'public.orders'::regclass) THEN
    CREATE TRIGGER orders_paid_day BEFORE INSERT OR UPDATE OF payment_status ON public.orders FOR EACH ROW EXECUTE FUNCTION public.order_paid_day();
  END IF;

  -- updated_at is the day of a refund that names none, so it stays as it is.
  ALTER TABLE public.orders DISABLE TRIGGER update_orders_updated_at;

  UPDATE public.orders o SET paid_at = k.at, paid_via = COALESCE(o.paid_via, k.via)
    FROM (
      SELECT x.id, said.via,
             COALESCE(x.cod_remitted_at, pay.captured_at, pay.told_at, said.at, marked.at, CASE WHEN x.source <> 'offline' THEN pay.created_at END) AS at
        FROM public.orders x
        -- The payment that settled the order, not what a change to it cost later. told_at: the day the customer said they
        -- sent it, on the proof or with the UTR that staff approved later.
        LEFT JOIN LATERAL (
          SELECT p.captured_at, p.created_at,
                 (SELECT LEAST(GREATEST(t.at, x.created_at), now()) FROM (
                    SELECT (b.paid_on + time '12:00') AT TIME ZONE public.store_tz() AS at FROM public.bank_transfer_proofs b WHERE b.id::text = p.gateway_response->>'proof_id'
                    UNION ALL
                    SELECT i.confirmed_at FROM public.upi_payment_intents i WHERE i.id::text = p.gateway_response->>'upi_intent_id'
                  ) t WHERE t.at IS NOT NULL LIMIT 1) AS told_at
            FROM public.payments p
           WHERE p.order_id = x.id AND p.status IN ('completed', 'refunded') AND COALESCE(p.payment_gateway, '') <> 'manual'
             AND COALESCE(p.gateway_response->>'purpose', '') NOT IN ('order_adjustment', 'variant_change')
           ORDER BY p.created_at LIMIT 1) pay ON true
        -- What staff said when they marked it paid: how, and the earlier day the assistant was told.
        LEFT JOIN LATERAL (
          SELECT NULLIF(a.metadata->>'payment_mode', '') AS via,
                 (SELECT (max(d)::date + time '12:00') AT TIME ZONE public.store_tz()
                    FROM generate_series((x.created_at AT TIME ZONE 'UTC')::date, (a.created_at AT TIME ZONE 'UTC')::date - 1, interval '1 day') d
                   WHERE a.metadata->>'note' LIKE '% on ' || to_char(d, 'YYYY-MM-DD') || ' (admin agent)') AS at
            FROM public.admin_audit_log a
           WHERE a.entity_type = 'order' AND a.entity_id = x.id::text AND a.diff->'payment_status'->>'to' = 'paid'
           ORDER BY a.created_at DESC LIMIT 1) said ON true
        -- When the change log saw it become paid; a typed invoice's draft was not paid yet, whatever it said.
        LEFT JOIN LATERAL (
          SELECT a.created_at AS at FROM public.admin_audit_log a
           WHERE a.entity_type = 'orders' AND a.entity_id = x.id::text AND a.diff->'payment_status'->>'to' = 'paid'
             AND a.diff->'payment_status'->>'from' IS DISTINCT FROM 'refunded'
             AND (x.source <> 'offline' OR a.created_at >= COALESCE(x.invoice_date, x.created_at))
           ORDER BY a.created_at DESC LIMIT 1) marked ON true
       WHERE x.paid_at IS NULL AND x.payment_status IN ('paid', 'refunded') AND x.status IS DISTINCT FROM 'draft' AND x.payment_mode <> 'marketplace') k
   WHERE k.id = o.id AND (k.at IS NOT NULL OR (k.via IS NOT NULL AND o.paid_via IS NULL));

  ALTER TABLE public.orders ENABLE TRIGGER update_orders_updated_at;
END
$$;

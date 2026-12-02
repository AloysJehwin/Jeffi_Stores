-- back_in_stock_notify takes WhatsApp chat sign-ups: email becomes optional (phone or email), the CHECK keeps one of them.
ALTER TABLE public.back_in_stock_notify ALTER COLUMN email DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'back_in_stock_notify_contact_check' AND conrelid = 'public.back_in_stock_notify'::regclass) THEN
    ALTER TABLE public.back_in_stock_notify ADD CONSTRAINT back_in_stock_notify_contact_check CHECK (email IS NOT NULL OR phone IS NOT NULL);
  END IF;
END $$;

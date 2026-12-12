-- Warehouses become the single ship-from entity. Copy each Delhivery pickup location into `warehouses` (a
-- warehouse with the same name takes the address instead of a duplicate) and record it as that warehouse's
-- Delhivery pickup location. The store's default pickup becomes the default warehouse.
-- On the flagship (which has the control-plane `tenants` table) only the flagship's own rows are copied.
-- The columns and tables come from the schema files. Safe to run twice.

DO $$
DECLARE
  flagship boolean := to_regclass('public.tenants') IS NOT NULL;
BEGIN
  IF to_regclass('public.delhivery_pickup_locations') IS NULL THEN
    RETURN;
  END IF;

  CREATE TEMP TABLE _pickups ON COMMIT DROP AS
    SELECT d.name, d.pin, d.phone, d.address, d.city, d.state, d.active, d.updated_at
      FROM public.delhivery_pickup_locations d
     WHERE NOT flagship OR d.tenant_id IS NULL OR d.tenant_id = '00000000-0000-0000-0000-000000000000'::uuid;

  UPDATE public.warehouses w
     SET address = COALESCE(NULLIF(w.address, ''), NULLIF(p.address, '')),
         phone = COALESCE(NULLIF(w.phone, ''), NULLIF(p.phone, '')),
         city = COALESCE(NULLIF(w.city, ''), NULLIF(p.city, '')),
         state = COALESCE(NULLIF(w.state, ''), NULLIF(p.state, '')),
         pincode = COALESCE(NULLIF(w.pincode, ''), NULLIF(p.pin, '')),
         updated_at = now()
    FROM _pickups p
   WHERE lower(w.name) = lower(p.name);

  INSERT INTO public.warehouses (name, code, address, phone, city, state, pincode, is_active)
  SELECT p.name,
         'DL-' || upper(left(regexp_replace(p.name, '[^A-Za-z0-9]', '', 'g'), 12)) || '-' || upper(left(md5(p.name), 4)),
         NULLIF(p.address, ''), NULLIF(p.phone, ''), NULLIF(p.city, ''), NULLIF(p.state, ''), NULLIF(p.pin, ''), p.active
    FROM _pickups p
   WHERE NOT EXISTS (SELECT 1 FROM public.warehouses w WHERE lower(w.name) = lower(p.name))
  ON CONFLICT (code) DO NOTHING;

  INSERT INTO public.warehouse_provider_locations (warehouse_id, provider, remote_name, status, synced_at)
  SELECT w.id, 'delhivery', p.name, CASE WHEN p.active THEN 'synced' ELSE 'deactivated' END, p.updated_at
    FROM _pickups p
    JOIN public.warehouses w ON lower(w.name) = lower(p.name)
  ON CONFLICT (warehouse_id, provider) DO NOTHING;

  UPDATE public.warehouses
     SET is_default = true, updated_at = now()
   WHERE NOT EXISTS (SELECT 1 FROM public.warehouses WHERE is_default)
     AND id = (
       SELECT w.id FROM public.warehouses w
         JOIN public.site_settings s ON s.key = 'delhivery_pickup_location' AND lower(s.value) = lower(w.name)
        WHERE w.is_active
        LIMIT 1
     );
END $$;

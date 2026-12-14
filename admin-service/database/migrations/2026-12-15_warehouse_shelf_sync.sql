-- One place, one warehouse. The 12-12 migration copied a store's Delhivery pickup into a ship-from warehouse
-- (code DL-…, no bins) next to the shelving warehouse that holds the bins (no address, no provider link): the same
-- place twice. When a store has exactly that pair and no other warehouse, fold the DL row into the shelving row:
-- it keeps its id and code (printed bin labels scan by code) and takes the name, address, contact, hours, default
-- flag and provider link; every reference moves over. Any other mix, or a pair that both list the same product
-- (whose stock count is right is a person's call), is left alone and listed with RAISE NOTICE.
-- Then every warehouse gets its own shelf location, `<code>-OPEN`, when it has none. Safe to run twice.

DO $$
DECLARE
  keep public.warehouses%ROWTYPE;
  dl public.warehouses%ROWTYPE;
  n_total int;
  n_dl int;
  n_shelf int;
  pair boolean;
  overlap boolean := false;
  r record;
BEGIN
  IF to_regclass('public.warehouses') IS NULL OR to_regclass('public.shelf_locations') IS NULL THEN
    RETURN;
  END IF;
  IF to_regclass('pg_temp._wh') IS NOT NULL THEN
    DROP TABLE pg_temp._wh;
  END IF;

  CREATE TEMP TABLE _wh ON COMMIT DROP AS
    SELECT w.id, w.code, w.name,
           EXISTS (SELECT 1 FROM public.shelf_locations s
                    WHERE s.warehouse_id = w.id
                      AND NOT (s.aisle_code = 'OPEN' AND s.rack_code = 'SHELF' AND s.shelf_code = '01' AND s.bin_code IS NULL)) AS has_bins,
           EXISTS (SELECT 1 FROM public.shelf_locations s WHERE s.warehouse_id = w.id) AS has_locations,
           EXISTS (SELECT 1 FROM public.shelf_stock ss JOIN public.shelf_locations s ON s.id = ss.location_id
                    WHERE s.warehouse_id = w.id AND ss.quantity <> 0) AS has_stock,
           COALESCE(NULLIF(btrim(w.address), ''), NULLIF(btrim(w.pincode), '')) IS NOT NULL AS has_address,
           EXISTS (SELECT 1 FROM public.warehouse_provider_locations p WHERE p.warehouse_id = w.id) AS has_provider
      FROM public.warehouses w;

  SELECT count(*) INTO n_total FROM _wh;
  SELECT count(*) INTO n_dl FROM _wh WHERE code LIKE 'DL-%' AND NOT has_bins AND NOT has_stock;
  SELECT count(*) INTO n_shelf FROM _wh WHERE code NOT LIKE 'DL-%' AND has_locations AND NOT has_address AND NOT has_provider;

  pair := n_total = 2 AND n_dl = 1 AND n_shelf = 1;
  IF pair THEN
    SELECT w.* INTO dl FROM public.warehouses w JOIN _wh USING (id) WHERE _wh.code LIKE 'DL-%' AND NOT _wh.has_bins AND NOT _wh.has_stock;
    SELECT w.* INTO keep FROM public.warehouses w JOIN _wh USING (id)
     WHERE _wh.code NOT LIKE 'DL-%' AND _wh.has_locations AND NOT _wh.has_address AND NOT _wh.has_provider;
    SELECT EXISTS (SELECT 1 FROM public.product_warehouses a JOIN public.product_warehouses b
                     ON b.product_id = a.product_id
                    AND b.variant_id IS NOT DISTINCT FROM a.variant_id
                    AND b.sub_variant_id IS NOT DISTINCT FROM a.sub_variant_id
                  WHERE a.warehouse_id = dl.id AND b.warehouse_id = keep.id) INTO overlap;
  END IF;

  IF pair AND NOT overlap THEN
    UPDATE public.orders SET warehouse_id = keep.id WHERE warehouse_id = dl.id;
    UPDATE public.orders SET suggested_warehouse_id = keep.id WHERE suggested_warehouse_id = dl.id;
    UPDATE public.order_items SET warehouse_id = keep.id WHERE warehouse_id = dl.id;
    UPDATE public.order_packages SET warehouse_id = keep.id WHERE warehouse_id = dl.id;
    UPDATE public.pack_sessions SET warehouse_id = keep.id WHERE warehouse_id = dl.id;
    UPDATE public.delhivery_pickup_requests SET warehouse_id = keep.id WHERE warehouse_id = dl.id;
    UPDATE public.warehouse_provider_locations SET warehouse_id = keep.id, updated_at = now() WHERE warehouse_id = dl.id;
    UPDATE public.product_warehouses SET warehouse_id = keep.id, updated_at = now() WHERE warehouse_id = dl.id;

    -- Cascades the DL row's empty open shelf. Frees the default slot first.
    DELETE FROM public.warehouses WHERE id = dl.id;

    UPDATE public.warehouses SET
      name = dl.name,
      address = COALESCE(NULLIF(btrim(dl.address), ''), keep.address),
      address_line2 = COALESCE(NULLIF(btrim(dl.address_line2), ''), keep.address_line2),
      contact_name = COALESCE(NULLIF(btrim(dl.contact_name), ''), keep.contact_name),
      phone = COALESCE(NULLIF(btrim(dl.phone), ''), keep.phone),
      email = COALESCE(NULLIF(btrim(dl.email), ''), keep.email),
      city = COALESCE(NULLIF(btrim(dl.city), ''), keep.city),
      state = COALESCE(NULLIF(btrim(dl.state), ''), keep.state),
      pincode = COALESCE(NULLIF(btrim(dl.pincode), ''), keep.pincode),
      country = COALESCE(NULLIF(btrim(dl.country), ''), keep.country),
      gstin = COALESCE(NULLIF(btrim(dl.gstin), ''), keep.gstin),
      opens_at = COALESCE(dl.opens_at, keep.opens_at),
      closes_at = COALESCE(dl.closes_at, keep.closes_at),
      cutoff_time = COALESCE(dl.cutoff_time, keep.cutoff_time),
      working_days = dl.working_days,
      is_default = dl.is_default OR keep.is_default,
      is_active = dl.is_active OR keep.is_active,
      updated_at = now()
    WHERE id = keep.id;

    UPDATE public.shelf_locations SET is_active = true
     WHERE warehouse_id = keep.id AND (dl.is_active OR keep.is_active)
       AND aisle_code = 'OPEN' AND rack_code = 'SHELF' AND shelf_code = '01' AND bin_code IS NULL;

    RAISE NOTICE 'warehouse_shelf_sync: merged % (%) into % (%), now "%"', dl.code, dl.id, keep.code, keep.id, dl.name;
  ELSIF n_total > 1 THEN
    IF overlap THEN
      RAISE NOTICE 'warehouse_shelf_sync: left for review: % and % both list the same products', dl.code, keep.code;
    END IF;
    FOR r IN SELECT * FROM _wh ORDER BY code LOOP
      RAISE NOTICE 'warehouse_shelf_sync: left for review: % "%" bins=% stock=% address=% provider=%',
        r.code, r.name, r.has_bins, r.has_stock, r.has_address, r.has_provider;
    END LOOP;
  END IF;

  INSERT INTO public.shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code, notes, is_active)
  SELECT w.id, 'OPEN', 'SHELF', '01', NULL, w.code || '-OPEN', 'Default open shelf', w.is_active
    FROM public.warehouses w
   WHERE NOT EXISTS (SELECT 1 FROM public.shelf_locations s
                      WHERE s.warehouse_id = w.id
                        AND s.aisle_code = 'OPEN' AND s.rack_code = 'SHELF' AND s.shelf_code = '01' AND s.bin_code IS NULL);
END $$;

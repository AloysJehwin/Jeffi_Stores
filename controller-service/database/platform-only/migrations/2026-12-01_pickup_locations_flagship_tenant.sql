-- Jeffi Stores is a tenant, so its Delhivery pickup locations carry its id instead of NULL (flagship DB only).
-- A row whose name already exists under the NIL id is left alone. Safe to run twice.
UPDATE delhivery_pickup_locations p
   SET tenant_id = '00000000-0000-0000-0000-000000000000', updated_at = now()
 WHERE p.tenant_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM delhivery_pickup_locations q
      WHERE q.tenant_id = '00000000-0000-0000-0000-000000000000' AND q.name = p.name
   );

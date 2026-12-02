-- Jeffi Stores becomes a tenant: the NIL id every flagship path already uses, slug 'platform' (reserved, so no
-- host resolves to it), on Azure, plan Enterprise, no subscription. Its usage is charged like any store's, to a
-- wallet that is unlimited. Safe to run twice.
INSERT INTO tenants (id, slug, display_name, plan_id, status, subscription_status, kind, cloud, payment_required,
                     service_types, messaging_addon)
VALUES ('00000000-0000-0000-0000-000000000000', 'platform', 'Jeffi Stores',
        (SELECT id FROM plans WHERE slug = 'enterprise'), 'active', 'active', 'flagship', 'azure', false,
        '{store,messaging,documents}', 'both')
ON CONFLICT (id) DO UPDATE SET kind = 'flagship', cloud = 'azure', updated_at = now();

INSERT INTO tenant_wallets (tenant_id, unlimited)
VALUES ('00000000-0000-0000-0000-000000000000', true)
ON CONFLICT (tenant_id) DO UPDATE SET unlimited = true, updated_at = now();

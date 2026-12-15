-- scheduled_social_posts also holds ecom.jeffistores.in's posts under an owner id that is no tenant
-- (lib/social/owner.ts), so it loses its tenants FK; purgeTenant deletes a store's rows. Safe to run twice.
ALTER TABLE public.scheduled_social_posts DROP CONSTRAINT IF EXISTS scheduled_social_posts_tenant_id_fkey;

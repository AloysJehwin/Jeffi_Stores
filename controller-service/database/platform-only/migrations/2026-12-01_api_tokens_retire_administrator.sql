-- The store-admin 'administrator' role is retired: tokens approved under it record super_admin. Safe to re-run.
DO $$
BEGIN
  IF to_regclass('public.admin_api_tokens') IS NOT NULL THEN
    UPDATE public.admin_api_tokens SET admin_role = 'super_admin' WHERE admin_role = 'administrator';
  END IF;
END $$;

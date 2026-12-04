-- The platform's OAuth and Meta apps now come only from the platform's secrets (GOOGLE_OAUTH_*, META_APP_*,
-- AMAZON_*, FLIPKART_APP_*, PINTEREST_APP_*, LINKEDIN_CLIENT_*, X_CLIENT_*), so the copies saved under the platform
-- tenant are deleted. Stores' own apps are not touched. The secrets must hold the values before this release:
-- a deleted client secret cannot be read back. Safe to run twice.
DELETE FROM public.tenant_integration_credentials
 WHERE tenant_id = '00000000-0000-0000-0000-000000000000'
   AND (provider = 'meta_app' OR provider LIKE 'oauth\_app:%');

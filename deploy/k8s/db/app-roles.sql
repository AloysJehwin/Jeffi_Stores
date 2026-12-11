-- jeffi_app: the services' login. Rows only (SELECT/INSERT/UPDATE/DELETE on every table, the sequences); no schema
-- changes: no CREATE on public, owns nothing. jeffi_scenario_reader: SELECT on exactly the campaign-scenario allowlist
-- (packages/store-core/src/lib/campaigns/scenario-tables.json); jeffi_app switches to it for that SQL.
-- Run as a superuser (15-app-roles.sh, after the schema steps); idempotent. psql variables:
--   migrator  the login that creates tables (app_user in production); its new tables get jeffi_app's grants
--   tables    the allowlist as a text[] literal, e.g. {users,orders}
SELECT 'CREATE ROLE jeffi_app LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jeffi_app') \gexec
SELECT 'CREATE ROLE jeffi_scenario_reader NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jeffi_scenario_reader') \gexec
ALTER ROLE jeffi_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
ALTER ROLE jeffi_scenario_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
SELECT format('GRANT CONNECT ON DATABASE %I TO jeffi_app', current_database()) \gexec
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- the migrator keeps CREATE whoever owns public (a restored dump can leave it with the master)
SELECT format('GRANT USAGE, CREATE ON SCHEMA public TO %I', :'migrator') \gexec
GRANT USAGE ON SCHEMA public TO jeffi_app, jeffi_scenario_reader;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO jeffi_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO jeffi_app;
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO jeffi_app', :'migrator') \gexec
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO jeffi_app', :'migrator') \gexec
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM jeffi_scenario_reader;
SELECT format('GRANT SELECT ON public.%I TO jeffi_scenario_reader', t) FROM unnest(:'tables'::text[]) t
  WHERE to_regclass(format('public.%I', t)) IS NOT NULL \gexec
GRANT jeffi_scenario_reader TO jeffi_app;

-- jeffi_app: the services' login. Rows only (SELECT/INSERT/UPDATE/DELETE on every table, the sequences); no schema
-- changes: no CREATE on public, owns nothing. jeffi_scenario_reader: SELECT on exactly the campaign-scenario allowlist
-- (infra/shared/store-core/src/lib/campaigns/scenario-tables.json); jeffi_app switches to it for that SQL.
-- Run as the master (15-app-roles.sh, after the schema steps): a superuser, or the managed server's admin, which is
-- not one (infra/deploy/azure/postgres/README.md); idempotent. psql variables:
--   migrator  the login that creates tables (app_user in production); its new tables get jeffi_app's grants
--   tables    the allowlist as a text[] literal, e.g. {users,orders}
SELECT 'CREATE ROLE jeffi_app LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jeffi_app') \gexec
SELECT 'CREATE ROLE jeffi_scenario_reader NOLOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'jeffi_scenario_reader') \gexec
-- Only a superuser may name SUPERUSER, REPLICATION or BYPASSRLS; roles a non-superuser made can't carry them, and the
-- check after says so.
SELECT format('ALTER ROLE jeffi_app LOGIN NOCREATEDB NOCREATEROLE INHERIT%s', s),
       format('ALTER ROLE jeffi_scenario_reader NOLOGIN NOCREATEDB NOCREATEROLE%s', s)
  FROM (SELECT CASE WHEN rolsuper THEN ' NOSUPERUSER NOREPLICATION NOBYPASSRLS' ELSE '' END AS s
          FROM pg_roles WHERE rolname = current_user) m \gexec
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('jeffi_app', 'jeffi_scenario_reader')
               AND (rolsuper OR rolreplication OR rolbypassrls)) THEN
    RAISE EXCEPTION 'jeffi_app or jeffi_scenario_reader has SUPERUSER, REPLICATION or BYPASSRLS';
  END IF;
END $$;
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
-- db_login_sessions(secs): every session opened in the last secs seconds, its login and where from, for the
-- controller's login watch (cron db-logins). jeffi_app can't see other logins' addresses in pg_stat_activity; this
-- returns those four columns only, as the master running this file (on the managed server its admin must see other
-- logins' addresses: pg_read_all_stats, which rehearse.sh checks).
CREATE OR REPLACE FUNCTION public.db_login_sessions(secs integer)
RETURNS TABLE (usename name, client text, application text, started timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT a.usename, host(a.client_addr), a.application_name, a.backend_start
    FROM pg_stat_activity a
   WHERE a.backend_type = 'client backend' AND a.usename IS NOT NULL
     AND a.backend_start > now() - make_interval(secs => $1)
$$;
REVOKE ALL ON FUNCTION public.db_login_sessions(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.db_login_sessions(integer) TO jeffi_app;

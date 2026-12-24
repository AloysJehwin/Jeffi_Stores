-- The store region functions (admin-service/database/functions.sql) on a database the schema diff brought up to date:
-- the diff adds tables, columns, indexes and constraints, never functions. Store databases get them from the tenant
-- fan-out, which loads functions.sql. Same definitions as the schema file; safe to run twice.

CREATE OR REPLACE FUNCTION public.store_country() RETURNS text
    LANGUAGE sql STABLE
    AS $$
  SELECT COALESCE(
    (SELECT upper(btrim(value)) FROM public.site_settings
     WHERE key = 'store_country' AND upper(btrim(value)) ~ '^[A-Z]{2}$' LIMIT 1),
    'IN')
$$;

CREATE OR REPLACE FUNCTION public.store_currency() RETURNS text
    LANGUAGE sql STABLE
    AS $$
  SELECT COALESCE(
    (SELECT upper(btrim(value)) FROM public.site_settings
     WHERE key = 'store_currency' AND upper(btrim(value)) ~ '^[A-Z]{3}$' LIMIT 1),
    'INR')
$$;

CREATE OR REPLACE FUNCTION public.store_tz() RETURNS text
    LANGUAGE plpgsql STABLE
    AS $$
DECLARE
  tz text;
BEGIN
  SELECT btrim(value) INTO tz FROM public.site_settings WHERE key = 'store_time_zone' LIMIT 1;
  IF tz IS NULL OR tz !~ '^[A-Za-z][A-Za-z0-9_+/-]*$' THEN
    RETURN 'Asia/Kolkata';
  END IF;
  PERFORM now() AT TIME ZONE tz;
  RETURN tz;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN 'Asia/Kolkata';
END
$$;

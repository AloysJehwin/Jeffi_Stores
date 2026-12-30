-- Row counts and sequence values of the current database, in the format dump-counts.pl reads from a dump (the caller
-- sorts): rows|<table>|<n> (ONLY: a dump holds each table's own rows) and seq|<sequence>|<value> <is_called>.
-- Extension members are left out, as pg_dump leaves out their data. Read-only.
SET search_path = pg_catalog;
SELECT format('SELECT %L || count(*) FROM ONLY %s', 'rows|' || c.oid::regclass || '|', c.oid::regclass)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind = 'r' AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast|temp)'
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
 ORDER BY 1 \gexec
SELECT format('SELECT %L || last_value || '' '' || CASE WHEN is_called THEN ''true'' ELSE ''false'' END FROM %s',
       'seq|' || c.oid::regclass || '|', c.oid::regclass)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind = 'S' AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND n.nspname !~ '^pg_(toast|temp)'
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
 ORDER BY 1 \gexec

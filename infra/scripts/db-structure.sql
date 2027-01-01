WITH -- The structure of the public schema, one JSON object per line; catalogs only, no table is read (db-structure.mjs).
mine AS ( -- what an extension brought is not ours
  SELECT c.oid, c.relname, c.relkind FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')
),
tables AS (SELECT oid, relname FROM mine WHERE relkind IN ('r', 'p')),
parts AS (
  SELECT 'table' AS kind, relname::text AS tbl, relname::text AS name, NULL::jsonb AS def FROM tables
  UNION ALL
  SELECT 'view', relname, relname, to_jsonb(pg_get_viewdef(oid)) FROM mine WHERE relkind IN ('v', 'm')
  UNION ALL
  SELECT 'sequence', m.relname, m.relname, to_jsonb(format_type(s.seqtypid, NULL)) FROM mine m JOIN pg_sequence s ON s.seqrelid = m.oid
  UNION ALL
  SELECT 'column', t.relname, a.attname, jsonb_build_object('pos', a.attnum, 'type', format_type(a.atttypid, a.atttypmod), 'notNull', a.attnotnull,
         'default', pg_get_expr(d.adbin, d.adrelid), 'generated', nullif(a.attgenerated::text || a.attidentity::text, ''))
    FROM tables t JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  UNION ALL
  SELECT CASE c.contype WHEN 'f' THEN 'foreign key' WHEN 'c' THEN 'check' ELSE 'key' END, t.relname, c.conname,
         jsonb_build_object('sql', regexp_replace(pg_get_constraintdef(c.oid), '\s+NOT VALID$', ''), 'valid', c.convalidated)
    FROM tables t JOIN pg_constraint c ON c.conrelid = t.oid AND c.contype IN ('p', 'u', 'x', 'f', 'c')
  UNION ALL
  SELECT CASE WHEN i.indisunique THEN 'unique index' ELSE 'index' END, t.relname, m.relname,
         jsonb_build_object('sql', pg_get_indexdef(i.indexrelid), 'valid', i.indisvalid)
    FROM tables t JOIN pg_index i ON i.indrelid = t.oid JOIN mine m ON m.oid = i.indexrelid
   WHERE NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conindid = i.indexrelid AND c.contype IN ('p', 'u', 'x'))
  UNION ALL
  SELECT 'function', p.proname, p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', to_jsonb(pg_get_functiondef(p.oid))
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f', 'p')
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  UNION ALL
  SELECT 'trigger', t.relname, g.tgname, jsonb_build_object('sql', pg_get_triggerdef(g.oid), 'valid', g.tgenabled <> 'D')
    FROM tables t JOIN pg_trigger g ON g.tgrelid = t.oid AND NOT g.tgisinternal
)
SELECT jsonb_build_object('kind', kind, 'table', tbl, 'name', name, 'def', def)::text FROM parts
 ORDER BY kind COLLATE "C", tbl COLLATE "C", name COLLATE "C"

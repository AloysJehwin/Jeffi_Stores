-- The current database's schema and the cluster's roles, one line per object (kind|name|detail), free of OIDs and of
-- the database's name, so the pod and the managed server can be compared line by line (compare.py; the caller sorts).
-- Run as the pod's superuser or the managed server's admin: each side's admin and Azure's own roles are left out, and
-- so are objects that belong to extensions (the extension lines carry their versions). An ACL left NULL is shown as
-- its default (acldefault): a restore leaves NULL where the source spelled the default out. Read-only.
SET search_path = pg_catalog;
SET timezone = 'UTC';
SET datestyle = 'ISO';
\set user_ns 'n.nspname NOT IN (''pg_catalog'', ''information_schema'') AND n.nspname !~ ''^pg_(toast|temp)'''
-- pgqs_secure_reader: on the managed server, not in Azure's docs; Query Store's by its name (pg_qs).
\set azure '''azure_pg_admin'', ''azuresu'', ''azure_superuser'', ''replication'', ''localadmin'', ''pgqs_secure_reader'''

SELECT format('database|-|owner=%s encoding=%s collate=%s ctype=%s provider=%s acl=%s', pg_get_userbyid(d.datdba),
       pg_encoding_to_char(d.encoding), d.datcollate, d.datctype, d.datlocprovider,
       coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(coalesce(d.datacl, acldefault('d', d.datdba))) a), '-'))
  FROM pg_database d WHERE d.datname = current_database();

SELECT format('dbsetting|%s|%s', coalesce(nullif(s.setrole, 0)::regrole::text, '-'), array_to_string(s.setconfig, ','))
  FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase WHERE d.datname = current_database();

SELECT format('extension|%s|schema=%s version=%s', quote_ident(e.extname), quote_ident(n.nspname), e.extversion)
  FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace;

SELECT format('schema|%s|owner=%s acl=%s', quote_ident(n.nspname), pg_get_userbyid(n.nspowner),
       coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(coalesce(n.nspacl, acldefault('n', n.nspowner))) a), '-'))
  FROM pg_namespace n
 WHERE :user_ns AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_namespace'::regclass AND d.objid = n.oid AND d.deptype = 'e');

SELECT format('rel|%s|kind=%s owner=%s acl=%s rls=%s/%s persistence=%s bound=%s options=%s', c.oid::regclass, c.relkind,
       pg_get_userbyid(c.relowner), coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text)
         FROM unnest(coalesce(c.relacl, acldefault(CASE WHEN c.relkind = 'S' THEN 's'::"char" ELSE 'r'::"char" END, c.relowner))) a), '-'),
       c.relrowsecurity, c.relforcerowsecurity, c.relpersistence, coalesce(pg_get_expr(c.relpartbound, c.oid), '-'),
       coalesce(array_to_string(c.reloptions, ','), '-'))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f', 'c') AND :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e');

SELECT format('sequence|%s|type=%s start=%s increment=%s min=%s max=%s cache=%s cycle=%s owned_by=%s', s.seqrelid::regclass,
       format_type(s.seqtypid, NULL), s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcache, s.seqcycle,
       coalesce((SELECT d.refobjid::regclass || '.' || quote_ident(a.attname) FROM pg_depend d
                   JOIN pg_attribute a ON a.attrelid = d.refobjid AND a.attnum = d.refobjsubid
                  WHERE d.classid = 'pg_class'::regclass AND d.objid = s.seqrelid AND d.refclassid = 'pg_class'::regclass
                    AND d.deptype IN ('a', 'i') LIMIT 1), '-'))
  FROM pg_sequence s JOIN pg_class c ON c.oid = s.seqrelid JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e');

SELECT format('comment|%s|%s', pg_describe_object(d.classoid, d.objoid, d.objsubid), md5(d.description))
  FROM pg_description d
 WHERE d.objoid >= 16384 AND d.classoid <> 'pg_extension'::regclass
   AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid = d.classoid AND e.objid = d.objoid AND e.deptype = 'e');

SELECT format('column|%s.%s|%s notnull=%s default=%s identity=%s generated=%s collation=%s', c.oid::regclass, quote_ident(a.attname),
       format_type(a.atttypid, a.atttypmod), a.attnotnull, coalesce(pg_get_expr(ad.adbin, ad.adrelid), '-'),
       coalesce(nullif(a.attidentity, ''), '-'), coalesce(nullif(a.attgenerated, ''), '-'),
       coalesce(CASE WHEN a.attcollation <> t.typcollation THEN a.attcollation::regcollation::text END, '-'))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
  JOIN pg_type t ON t.oid = a.atttypid
  LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
 WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f', 'c') AND :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e');

SELECT format('constraint|%s.%s|%s validated=%s deferrable=%s/%s',
       coalesce(nullif(co.conrelid, 0)::regclass::text, co.contypid::regtype::text), quote_ident(co.conname),
       pg_get_constraintdef(co.oid, true), co.convalidated, co.condeferrable, co.condeferred)
  FROM pg_constraint co JOIN pg_namespace n ON n.oid = co.connamespace
 WHERE :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = co.conrelid AND d.deptype = 'e')
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = co.contypid AND d.deptype = 'e');

SELECT format('index|%s|%s valid=%s ready=%s', i.indexrelid::regclass, pg_get_indexdef(i.indexrelid), i.indisvalid, i.indisready)
  FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = i.indrelid AND d.deptype = 'e');

SELECT format('function|%s.%s(%s)|kind=%s owner=%s lang=%s secdef=%s volatility=%s strict=%s returns=%s config=%s acl=%s src=%s',
       quote_ident(n.nspname), quote_ident(p.proname), pg_get_function_identity_arguments(p.oid), p.prokind,
       pg_get_userbyid(p.proowner), l.lanname, p.prosecdef, p.provolatile, p.proisstrict,
       coalesce(pg_get_function_result(p.oid), '-'), coalesce(array_to_string(p.proconfig, ','), '-'),
       coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(coalesce(p.proacl, acldefault('f', p.proowner))) a), '-'),
       md5(p.prosrc))
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_language l ON l.oid = p.prolang
 WHERE :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e');

SELECT format('trigger|%s.%s|%s enabled=%s', t.tgrelid::regclass, quote_ident(t.tgname), pg_get_triggerdef(t.oid, true), t.tgenabled)
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE NOT t.tgisinternal AND :user_ns;

SELECT format('view|%s|%s', c.oid::regclass, regexp_replace(pg_get_viewdef(c.oid, true), '\s+', ' ', 'g'))
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE c.relkind IN ('v', 'm') AND :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e');

SELECT format('type|%s|type=%s owner=%s labels=%s base=%s notnull=%s default=%s acl=%s', t.oid::regtype, t.typtype,
       pg_get_userbyid(t.typowner),
       coalesce((SELECT string_agg(quote_literal(e.enumlabel), ',' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = t.oid), '-'),
       CASE WHEN t.typtype = 'd' THEN format_type(t.typbasetype, t.typtypmod) ELSE '-' END, t.typnotnull, coalesce(t.typdefault, '-'),
       coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(coalesce(t.typacl, acldefault('T', t.typowner))) a), '-'))
  FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
 WHERE t.typtype IN ('e', 'd', 'r') AND :user_ns
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_type'::regclass AND d.objid = t.oid AND d.deptype IN ('e', 'i'));

SELECT format('policy|%s.%s|cmd=%s permissive=%s roles=%s using=%s check=%s', p.polrelid::regclass, quote_ident(p.polname),
       p.polcmd, p.polpermissive,
       (SELECT string_agg(r, ',' ORDER BY r) FROM (SELECT CASE WHEN x = 0 THEN 'public' ELSE pg_get_userbyid(x)::text END AS r
          FROM unnest(p.polroles) x) s),
       coalesce(pg_get_expr(p.polqual, p.polrelid), '-'), coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '-'))
  FROM pg_policy p;

SELECT format('defacl|%s %s %s|%s', pg_get_userbyid(d.defaclrole), coalesce(quote_ident(n.nspname), '-'), d.defaclobjtype,
       coalesce((SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(d.defaclacl) a), '-'))
  FROM pg_default_acl d LEFT JOIN pg_namespace n ON n.oid = d.defaclnamespace;

SELECT format('largeobjects|-|%s', count(*)) FROM pg_largeobject_metadata;

SELECT format('role|%s|login=%s inherit=%s createrole=%s createdb=%s superuser=%s replication=%s bypassrls=%s connlimit=%s validuntil=%s config=%s',
       quote_ident(r.rolname), r.rolcanlogin, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolsuper, r.rolreplication,
       r.rolbypassrls, r.rolconnlimit, coalesce(r.rolvaliduntil::text, '-'), coalesce(array_to_string(r.rolconfig, ','), '-'))
  FROM pg_roles r
 WHERE r.rolname !~ '^pg_' AND r.rolname <> current_user AND r.rolname NOT IN (:azure);

SELECT DISTINCT format('member|%s in %s|admin=%s inherit=%s set=%s', quote_ident(pg_get_userbyid(m.member)),
       quote_ident(pg_get_userbyid(m.roleid)), m.admin_option, m.inherit_option, m.set_option)
  FROM pg_auth_members m
 WHERE pg_get_userbyid(m.member) <> current_user AND pg_get_userbyid(m.roleid) <> current_user
   AND pg_get_userbyid(m.member) NOT IN (:azure) AND pg_get_userbyid(m.roleid) NOT IN (:azure);

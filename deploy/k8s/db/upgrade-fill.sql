-- upgrade-check.sh: made-up rows in every table, 40 at most, by the column's type; a list in a CHECK gives its words.
-- Then every foreign key gets a parent's key by row number, and a row that still points nowhere goes.
SET session_replication_role = replica;
SET client_min_messages = warning;
DO $$
DECLARE t record; c record; cols text; vals text; v text; words text[]; n int;
BEGIN
  FOR t IN SELECT r.oid, r.relname FROM pg_class r
            WHERE r.relnamespace = 'public'::regnamespace AND r.relkind = 'r' AND r.relname <> 'schema_migrations' ORDER BY 2 LOOP
    cols := ''; vals := '';
    FOR c IN SELECT a.attnum, a.attname, a.attnotnull, ty.typname, ty.typcategory, ty.typtype, ty.oid AS typ, a.atttypmod, a.attgenerated,
                    pg_get_expr(d.adbin, d.adrelid) AS def
               FROM pg_attribute a JOIN pg_type ty ON ty.oid = a.atttypid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
              WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped LOOP
      CONTINUE WHEN c.attgenerated <> '' OR (c.def IS NOT NULL AND c.def LIKE 'nextval%');
      SELECT array_agg(m[1]) INTO words FROM pg_constraint k, regexp_matches(pg_get_constraintdef(k.oid), '''([^'']+)''', 'g') m
       WHERE k.conrelid = t.oid AND k.contype = 'c' AND k.conkey = ARRAY[c.attnum] AND pg_get_constraintdef(k.oid) ~ 'ANY|=';
      CONTINUE WHEN c.def IS NOT NULL AND c.attnotnull AND words IS NULL AND c.typname <> 'uuid';
      v := CASE
        WHEN words IS NOT NULL AND c.typcategory = 'S' THEN format('(%L::text[])[1 + g %% %s]', words, array_length(words, 1))
        WHEN c.typtype = 'e' THEN format('(enum_range(NULL::%I))[1]', c.typname)
        WHEN c.typname = 'uuid' THEN 'gen_random_uuid()'
        WHEN c.typcategory = 'A' THEN quote_literal('{}')
        WHEN c.typcategory = 'S' THEN CASE WHEN c.atttypmod > 4 AND c.atttypmod - 4 < 24 THEN format('left(md5(g::text), %s)', c.atttypmod - 4) ELSE format('%L || g', left(c.attname, 8) || '-') END
        WHEN c.typname IN ('int2', 'int4', 'int8') THEN '(g % 90) + 1'
        WHEN c.typname IN ('numeric', 'float4', 'float8') THEN '(g % 9) + 0.5'
        WHEN c.typname = 'bool' THEN 'g % 2 = 0'
        WHEN c.typname IN ('timestamptz', 'timestamp') THEN 'now() - g * interval ''7 hours'''
        WHEN c.typname = 'date' THEN 'current_date - g'
        WHEN c.typname IN ('json', 'jsonb') THEN quote_literal('{}')
        WHEN c.typname = 'inet' THEN quote_literal('10.0.0.1')
        WHEN c.typname = 'bytea' THEN quote_literal('\x00')
        WHEN c.typname LIKE 'time%' THEN quote_literal('10:00')
        WHEN c.typname = 'interval' THEN quote_literal('1 hour')
        WHEN c.typname = 'tsvector' THEN quote_literal('')
        ELSE NULL END;
      CONTINUE WHEN v IS NULL;
      IF NOT c.attnotnull AND words IS NULL THEN v := format('CASE WHEN g %% 3 = 0 THEN NULL ELSE %s END', v); END IF;
      cols := cols || ',' || quote_ident(c.attname); vals := vals || ',(' || v || ')::' || format_type(c.typ, c.atttypmod);
    END LOOP;
    CONTINUE WHEN cols = '';
    FOR i IN 1..40 LOOP
      BEGIN
        EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM (SELECT %s AS g) x', t.relname, substr(cols, 2), substr(vals, 2), i);
      EXCEPTION WHEN OTHERS THEN NULL; END;
    END LOOP;
  END LOOP;
END $$;

CREATE TEMP VIEW links AS
  SELECT c.conrelid::regclass AS child, c.confrelid::regclass AS parent, min(quote_ident(a.attname)) AS col, min(quote_ident(p.attname)) AS key, count(*) AS cols,
         string_agg(format('t.%I IS NOT NULL', a.attname), ' AND ') AS set_, string_agg(format('p.%I = t.%I', p.attname, a.attname), ' AND ') AS same
    FROM pg_constraint c, unnest(c.conkey, c.confkey) AS k(child, parent), pg_attribute a, pg_attribute p
   WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace AND a.attrelid = c.conrelid AND a.attnum = k.child AND p.attrelid = c.confrelid AND p.attnum = k.parent
   GROUP BY c.oid;
DO $$
DECLARE k record; n bigint; gone bigint; filled int := 0; bare text := ''; t regclass; found_ boolean;
BEGIN
  FOR pass IN 1..3 LOOP
    FOR k IN SELECT * FROM links WHERE cols = 1 LOOP
      BEGIN
        EXECUTE format('WITH x AS (SELECT ctid AS id, row_number() OVER () AS n FROM %1$s WHERE %2$s IS NOT NULL), y AS (SELECT %4$s AS key, row_number() OVER () AS n, count(*) OVER () AS of FROM %3$s)
          UPDATE %1$s t SET %2$s = y.key FROM x JOIN y ON y.n = 1 + (x.n - 1) %% y.of WHERE t.ctid = x.id', k.child, k.col, k.parent, k.key);
      EXCEPTION WHEN OTHERS THEN NULL; END;
    END LOOP;
  END LOOP;
  LOOP
    gone := 0;
    FOR k IN SELECT * FROM links LOOP
      EXECUTE format('DELETE FROM %s t WHERE %s AND NOT EXISTS (SELECT 1 FROM %s p WHERE %s)', k.child, k.set_, k.parent, k.same);
      GET DIAGNOSTICS n = ROW_COUNT; gone := gone + n;
    END LOOP;
    EXIT WHEN gone = 0;
  END LOOP;
  FOR t IN SELECT oid::regclass FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> 'schema_migrations' ORDER BY relname LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s)', t) INTO found_;
    IF found_ THEN filled := filled + 1; ELSE bare := bare || ' ' || t; END IF;
  END LOOP;
  RAISE WARNING 'made-up rows in % tables, none in:%', filled, bare;
END $$;

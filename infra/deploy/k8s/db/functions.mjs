#!/usr/bin/env node
// Prints the SQL that gives jeffi_stores these functions as admin-service/database/functions.sql has them: a release never
// replaces a function, so the main database kept its first version (stores get theirs from the fan-out). 12-manual.sh runs it
// before manual.sql. To bring another one along, add it with the fingerprints of its earlier bodies:
//   md5(regexp_replace(prosrc, '\s+', ' ', 'g'))
// A body that is neither ours nor an earlier one of ours was repaired by hand: it stays, and a WARNING names it.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const FILE = new URL('../../../../admin-service/database/functions.sql', import.meta.url)

export const EARLIER = {
  'audit_label_for(text,text)': ['e04fe1cbed2370162366338328355326', '2e9e52cff67e6ce6dce7fa4bacf9a59d'],
  'audit_row_change()': ['3140f292c642894354217ed193948240', 'ec2ae98a8fe2fa3076e68052b847fa62'],
  'merge_guest_cart_to_user(uuid,uuid)': ['8d1e425d44676f65b946ab380234360b', '3f7c3e416330bea66abe86639ec72ad2'],
  'normalize_product_specifications()': [],
  'validate_product_image_limit()': ['5ed9538cd85d901574cfdcc8c1133681'],
}

export const fingerprint = body => createHash('md5').update(body.replace(/\s+/g, ' ')).digest('hex')

export function statements(sql = readFileSync(FILE, 'utf8'), known = EARLIER) {
  return Object.entries(known).map(([sig, earlier]) => {
    const name = sig.split('(')[0]
    const m = new RegExp(`CREATE (FUNCTION public\\.${name}\\([\\s\\S]*?AS\\s+(\\$\\w*\\$)([\\s\\S]*?)\\2;)`).exec(sql)
    if (!m) throw new Error(`${name} is not in admin-service/database/functions.sql`)
    return `DO $do$
DECLARE f pg_proc;
BEGIN
  SELECT * INTO f FROM pg_proc WHERE oid = to_regprocedure('public.${sig}');
  IF md5(regexp_replace(f.prosrc, '\\s+', ' ', 'g')) <> ALL ('{${[fingerprint(m[3]), ...earlier].join(',')}}') THEN
    RAISE WARNING 'function ${name}: repaired by hand on this database, left as it is';
  ELSIF NOT pg_has_role(f.proowner, 'MEMBER') THEN
    RAISE WARNING 'function ${name}: belongs to %, left as it is', f.proowner::regrole;
  ELSE
    EXECUTE $fn$CREATE OR REPLACE ${m[1]}$fn$;
  END IF;
END $do$;
`
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(statements().join('\n'))

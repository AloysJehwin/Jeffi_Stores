#!/bin/bash
# Inside the copy pod that ../copy.sh starts, never on a workstation: one database from SRC to DST over the cluster
# network, TLS verified on both ends. Stages, each timed into times.txt: fetch (pg_dump, or the backup the pod's fetch
# container downloaded; ROLES=copy adds SRC's roles), count (rows and sequences read from the dump), roles, database
# (created like SRC_DB and marked "pg-managed: <MARK> <STAMP>"; only a database with that MARK is ever replaced),
# restore, analyze, compare (counts, schemas, roles, logins, the backup's dumps as DST's admin). done holds 0 at the
# end, or the stage that failed. infra/deploy/azure/postgres/README.md (The move) has the details.
set -euo pipefail
cd /work
: "${MODE:?}" "${SRC_HOST:?}" "${SRC_DB:?}" "${SRC_CA:?}" "${DST_HOST:?}" "${DST_DB:?}" "${DST_CA:?}" "${ADMIN:?}" "${MARK:?}" "${STAMP:?}"
JOBS=${JOBS:-4} ROLES=${ROLES:-copy} LOGIN_CHECK=${LOGIN_CHECK:-}
export PGPASSFILE=/work/pgpass PGAPPNAME=pg-managed-copy PGCONNECT_TIMEOUT=20 PGGSSENCMODE=disable
ci() { echo "host=$1 port=5432 dbname=$2 user=$3 sslmode=verify-full sslrootcert=$4"; }
src_ci() { ci "$SRC_HOST" "${1:-$SRC_DB}" "$ADMIN" "$SRC_CA"; }
dst_ci() { ci "$DST_HOST" "${1:-$DST_DB}" "${2:-$ADMIN}" "$DST_CA"; }
src() { local db=$1; shift; psql -X -q -v ON_ERROR_STOP=1 -d "$(src_ci "$db")" "$@"; }
dst() { local db=$1; shift; psql -X -q -v ON_ERROR_STOP=1 -d "$(dst_ci "$db")" "$@"; }
note() { echo "$1=$2" >> result.txt; }
# Statements that may fail on DST (role settings, predefined-role grants, database settings): one by one, each failure logged.
each() { # <sql file> <db> <log>
  local stmt out
  : > "$3"
  while IFS= read -r stmt; do
    [ -n "$stmt" ] || continue
    out=$(dst "$2" -c "$stmt" 2>&1 < /dev/null) || printf 'FAILED %s -- %s\n' "$stmt" "$(echo "$out" | head -1)" >> "$3"
  done < "$1"
}
STAGE=start T0=$(date +%s)
trap 'rc=$?; if [ "$rc" != 0 ]; then echo "$STAGE|$(( $(date +%s) - T0 ))|$rc" >> times.txt; echo "$STAGE" > done; fi' EXIT
stage() { STAGE=$1; T0=$(date +%s); echo "== $1 ($(date -u +%H:%M:%S) UTC)"; "stage_$1"; echo "$1|$(( $(date +%s) - T0 ))|0" >> times.txt; }

stage_fetch() {
  if [ "$MODE" = live ]; then
    pg_dump -Fc -Z 6 -d "$(src_ci)" -f source.dump
    echo "live $SRC_DB on $SRC_HOST" > source.name
  else
    [ -s source.dump ] && [ -s source.name ] || { echo "the fetch container left no dump" >&2; return 1; }
  fi
  note source "$(cat source.name)"
  note dump_bytes "$(wc -c < source.dump | tr -d ' ')"
  pg_restore -l source.dump > toc.txt
  grep -E '^; (Archive created at|Dumped from database version|Dumped by pg_dump version)' toc.txt | sed 's/^; //' | tee toc-head.txt
  if [ "$ROLES" = copy ]; then pg_dumpall -r --no-role-passwords -d "$(src_ci postgres)" -f roles.sql; fi
}

stage_count() {
  pg_restore -a -f - source.dump | perl dump-counts.pl | LC_ALL=C sort > dump-counts.txt
  grep -v ' EXTENSION ' toc.txt > restore.list
  note dump_tables "$(grep -c '^rows|' dump-counts.txt || true)"
  note dump_sequences "$(grep -c '^seq|' dump-counts.txt || true)"
  echo "   $(grep -c '^rows|' dump-counts.txt || true) tables, $(grep -c '^seq|' dump-counts.txt || true) sequences in the dump"
}

# DST's admin is no superuser: it gets each role WITH INHERIT, SET so it may give objects to their owners and grant on
# them. Verifiers go from SRC's pg_authid straight into DST, never printed, inside DO blocks that log_statement = ddl
# leaves out of DST's log.
stage_roles() {
  if [ "$ROLES" != copy ]; then echo "   left as they are on $DST_HOST (ROLES=$ROLES)"; return 0; fi
  perl roles-filter.pl "$ADMIN" roles-optional.sql < roles.sql > roles-main.sql 2> roles-left-out.txt
  dst postgres -f roles-main.sql
  each roles-optional.sql postgres roles-optional.log
  src postgres -At -c "SELECT format('DO \$pgm\$ BEGIN EXECUTE %L; END \$pgm\$;', format('ALTER ROLE %I PASSWORD %L', rolname, rolpassword)) FROM pg_authid
    WHERE rolpassword IS NOT NULL AND rolname <> current_user AND rolname !~ '^pg_'" | dst postgres
  src postgres -At -c "SELECT rolname FROM pg_authid WHERE rolcanlogin AND rolpassword IS NOT NULL
    AND rolpassword !~ '^SCRAM-SHA-256\\\$' ORDER BY 1" > non-scram.txt
  src postgres -At -c "SELECT format('GRANT %I TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;', rolname) FROM pg_roles
    WHERE rolname !~ '^pg_' AND rolname <> current_user ORDER BY 1" | dst postgres
  note roles_optional_failed "$(grep -c '^FAILED' roles-optional.log || true)"
  echo "   $(grep -c '^DO ' roles-main.sql || true) roles; $(grep -c '^FAILED' roles-optional.log || true) optional statement(s) failed"
}

stage_database() {
  local props owner enc collate ctype prov icu cur loc ext nsp ver
  props=$(src postgres -At -F '|' -c "SELECT pg_get_userbyid(datdba), pg_encoding_to_char(encoding), datcollate, datctype,
    datlocprovider, coalesce(daticulocale, '') FROM pg_database WHERE datname = '$SRC_DB'")
  [ -n "$props" ] || { echo "$SRC_DB is not on $SRC_HOST" >&2; return 1; }
  IFS='|' read -r owner enc collate ctype prov icu <<< "$props"
  cur=$(dst postgres -At -c "SELECT coalesce(shobj_description(oid, 'pg_database'), '(no comment)') FROM pg_database WHERE datname = '$DST_DB'")
  if [ -n "$cur" ]; then
    case $cur in
      "pg-managed: $MARK "*) echo "   replacing $DST_DB ($cur)"; dst postgres -c "DROP DATABASE \"$DST_DB\" WITH (FORCE)" ;;
      *) echo "$DST_DB already exists on $DST_HOST and is not a copy this run may replace (comment: $cur)" >&2; return 1 ;;
    esac
  fi
  loc="LOCALE_PROVIDER = libc"
  if [ "$prov" = i ]; then loc="LOCALE_PROVIDER = icu ICU_LOCALE = '$icu'"; fi
  dst postgres -c "CREATE DATABASE \"$DST_DB\" OWNER \"$owner\" TEMPLATE template0 ENCODING '$enc' $loc LC_COLLATE '$collate' LC_CTYPE '$ctype'"
  dst postgres -c "COMMENT ON DATABASE \"$DST_DB\" IS 'pg-managed: $MARK $STAMP'"
  echo "   $DST_DB created (owner $owner, $enc, $collate)"
  # pg_dump leaves the database's own grants and settings out without --create: taken from SRC_DB's catalog.
  src postgres -At -v src="$SRC_DB" -v dst="$DST_DB" <<'SQL' | dst postgres
SELECT stmt FROM (
  SELECT 0 AS o, format('REVOKE ALL ON DATABASE %I FROM PUBLIC;', :'dst') AS stmt FROM pg_database WHERE datname = :'src' AND datacl IS NOT NULL
  UNION ALL
  SELECT 1, format('GRANT %s ON DATABASE %I TO %s%s;', a.privilege_type, :'dst',
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END,
         CASE WHEN a.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END)
    FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname = :'src' AND a.grantee <> d.datdba) s
ORDER BY o, stmt;
SQL
  src postgres -At -v src="$SRC_DB" -v dst="$DST_DB" > db-settings.sql <<'SQL'
SELECT CASE WHEN s.setrole = 0 THEN format('ALTER DATABASE %I SET %s = %L;', :'dst', split_part(c, '=', 1), substr(c, strpos(c, '=') + 1))
       ELSE format('ALTER ROLE %I IN DATABASE %I SET %s = %L;', pg_get_userbyid(s.setrole), :'dst', split_part(c, '=', 1), substr(c, strpos(c, '=') + 1)) END
  FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase, unnest(s.setconfig) c
 WHERE d.datname = :'src' ORDER BY 1;
SQL
  each db-settings.sql postgres db-settings.log
  src "$SRC_DB" -At -F '|' -c "SELECT e.extname, n.nspname, e.extversion FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname <> 'plpgsql' ORDER BY 1" > extensions.txt
  while IFS='|' read -r ext nsp ver; do
    if dst "$DST_DB" -c "CREATE EXTENSION IF NOT EXISTS \"$ext\" WITH SCHEMA \"$nsp\" VERSION '$ver'" < /dev/null 2>/dev/null; then
      echo "   extension $ext $ver"
    else
      dst "$DST_DB" -c "CREATE EXTENSION IF NOT EXISTS \"$ext\" WITH SCHEMA \"$nsp\"" < /dev/null
      echo "   extension $ext: $ver is not offered on $DST_HOST, created at $(dst "$DST_DB" -At -c "SELECT extversion FROM pg_extension WHERE extname = '$ext'" < /dev/null)"
    fi
  done < extensions.txt
}

stage_restore() {
  local rc=0 n
  pg_restore -j "$JOBS" -L restore.list -d "$(dst_ci)" source.dump > restore.log 2>&1 || rc=$?
  n=$(grep -c '^pg_restore: error' restore.log || true)
  note restore_exit "$rc"
  note restore_errors "$n"
  echo "   pg_restore exit $rc, $n error line(s)"
}

stage_analyze() {
  local s args=()
  while IFS= read -r s; do args+=(--schema="$s"); done < <(dst "$DST_DB" -At -c "SELECT nspname FROM pg_namespace
    WHERE nspname NOT IN ('pg_catalog', 'information_schema') AND nspname !~ '^pg_' ORDER BY 1")
  vacuumdb --analyze-only -q -j "$JOBS" "${args[@]}" -d "$(dst_ci)"
}

stage_compare() {
  local u out
  dst "$DST_DB" -At -f counts.sql | LC_ALL=C sort > target-counts.txt
  src "$SRC_DB" -At -f fingerprint.sql | LC_ALL=C sort > source-catalog.txt
  dst "$DST_DB" -At -f fingerprint.sql | LC_ALL=C sort > target-catalog.txt
  src postgres -At -F '|' -c "SELECT rolname, rolsuper, rolcanlogin FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY 1" > source-roles.txt
  dst postgres -At -F '|' -c "SELECT rolname, rolsuper, rolcanlogin FROM pg_roles WHERE rolname !~ '^pg_' ORDER BY 1" > target-roles.txt
  dst postgres -At -F '|' -c "SELECT r.rolname, pg_has_role(current_user, r.oid, 'USAGE') FROM pg_roles r
    WHERE r.rolcanlogin AND r.rolname !~ '^pg_' AND r.rolname <> current_user ORDER BY 1" > visibility.txt
  dst postgres -At -c "SELECT 'pg_read_all_stats|' || pg_has_role(current_user, 'pg_read_all_stats', 'USAGE')" >> visibility.txt
  : > logins.txt
  for u in $LOGIN_CHECK; do
    if out=$(psql -X -At -d "$(dst_ci "$DST_DB" "$u")" -c 'SELECT current_user' 2>&1 < /dev/null); then echo "$u|ok" >> logins.txt
    else echo "$u|FAIL $(echo "$out" | head -1)" >> logins.txt; fi
  done
  # What the 4-hourly backup runs (infra/deploy/k8s/overlays/azure/postgres.yaml), as DST's admin: it must work there too.
  if pg_dumpall --globals-only --no-role-passwords -d "$(dst_ci postgres)" -f target-globals.sql 2> target-globals.err; then note dst_globals ok
  else note dst_globals FAIL; fi
  if [ "${DUMP_CHECK:-0}" = 1 ]; then
    # --no-sync: fsync of /dev/null fails (EINVAL) once the dump has read everything.
    if pg_dump --no-sync -Fc -Z 0 -d "$(dst_ci)" -f /dev/null 2> target-dump.err; then note dst_dump ok; else note dst_dump FAIL; fi
  fi
  note dst_version "$(dst postgres -At -c 'SHOW server_version')"
  note src_version "$(src postgres -At -c 'SHOW server_version')"
  note dst_max_connections "$(dst postgres -At -c 'SHOW max_connections')"
  note dst_db_bytes "$(dst postgres -At -c "SELECT pg_database_size('$DST_DB')")"
}

for s in fetch count roles database restore analyze compare; do stage "$s"; done
STAGE=done
echo 0 > done
echo "== finished ($(date -u +%H:%M:%S) UTC)"

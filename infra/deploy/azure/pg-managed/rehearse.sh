#!/bin/bash
# Rehearses the move with live untouched: the newest backup (REHEARSE_SOURCE=live: a pg_dump of the pod, read only)
# restored by the copy pod into jeffi_rehearsal on the managed server, then compared: rows and sequences against the
# dump, every schema object, roles, logins and extensions against the pod; times printed. cleanup drops the copy
# (KEEP=1 keeps it, scrubbed by rehearsal/safe-mode.sql); client checks the path release scripts take from this
# machine (FLAGSHIP_DB=managed over the tailnet), reach the path from every store node. A pass of copy is what
# switch.sh asks for. Dry run by default.
# Usage: bash infra/deploy/azure/pg-managed/rehearse.sh [--apply] [--from <step> | --step <step>] [--list]
set -euo pipefail
source "$(dirname "$0")/common.sh"
STEPS=(preflight pod copy cleanup client reach)
SOURCE=${REHEARSE_SOURCE:-backup}
DB=${REHEARSE_DB:-jeffi_rehearsal}
case $SOURCE in backup|live) ;; *) die "REHEARSE_SOURCE is backup or live, not $SOURCE" ;; esac
[ "$DB" != jeffi_stores ] || die "the rehearsal never writes jeffi_stores"

step_preflight() {
  local t
  preflight_common
  t=$(flagship_db_target)
  echo "   FLAGSHIP_DB: $t"
  [ "$t" = pod ] || die "the target is already $t: rehearsals are for before the switch"
  echo "   source: $SOURCE; target database: $DB"
}

step_pod() {
  pod_up "$SOURCE"
  if dry "would check both servers from $POD"; then return 0; fi
  pod_checks
}

step_copy() {
  ensure_pod "$SOURCE"
  [ "$SOURCE" = live ] || echo "   (a release since the backup shows as schema differences: REHEARSE_SOURCE=live then)"
  copy_and_compare rehearsal pod jeffi_stores managed "$DB" "$SOURCE" rehearsal DUMP_CHECK=1
  if $APPLY; then date -u +%FT%TZ > "$RUN_DIR/passed"; fi
}

step_cleanup() {
  local c sec=0
  if dry "would $([ "${KEEP:-0}" = 1 ] && echo "keep $DB, scrubbed by safe-mode.sql" || echo "drop $DB"), then delete $POD"; then return 0; fi
  ensure_pod
  c=$(pod_q managed postgres "SELECT coalesce(shobj_description(oid, 'pg_database'), '-') FROM pg_database WHERE datname = '$DB'")
  if [ -n "$c" ]; then
    case $c in "pg-managed: rehearsal "*) ;; *) die "$DB on the managed server is not a rehearsal copy ($c): left alone" ;; esac
    if [ "${KEEP:-0}" = 1 ]; then
      pod_sql managed "$DB" < "$REPO/infra/deploy/azure/rehearsal/safe-mode.sql" 2>&1 | sed -E 's/^psql:[^ ]+ NOTICE: +//; s/^/   /'
      echo "   $DB kept and scrubbed; this step without KEEP=1 drops it"
    else
      pod_q managed postgres "DROP DATABASE \"$DB\" WITH (FORCE)"
      echo "   $DB dropped"
    fi
  fi
  pod_down
  echo "   $POD deleted"
  for t in $(cut -d'|' -f2 "$RUN_DIR/rehearsal/times.txt" 2>/dev/null); do sec=$((sec + t)); done
  [ "$sec" = 0 ] || echo "   the copy took ${sec}s in the pod; the switch adds a live pg_dump ($([ "$SOURCE" = live ] && echo included || echo 'about 30 s today')) and about 5 min for freeze, point and thaw"
}

step_client() {
  if dry "would connect from here as the release scripts will (FLAGSHIP_DB=managed): $MANAGED_HOST over the tailnet, TLS verify-full"; then return 0; fi
  lib_run managed '
    az_db
    echo "   reached $AZ_PG_HOST${AZ_PG_HOSTADDR:+ at $AZ_PG_HOSTADDR}, TLS verify-full"
    echo "   as the admin: $(psql_master postgres -Atc "select current_user")"
    echo "   as app_user: $(psql_app postgres -Atc "select current_user")"'
}

step_reach() { reach_from_store_nodes; }

main "$@"

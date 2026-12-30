#!/bin/bash
# The switch to the managed server, with a write freeze of about 15 minutes: preflight, pod (the copy pod reaches
# both), freeze (apps, workers, CronJobs and stores stopped), read-only (the pod refuses writes, no session left),
# copy (pg_dump of the pod into jeffi_stores on the managed server, compared exactly), point (Key Vault: the target,
# the services' URLs; the backup follows), thaw (writes land on the managed server from here on), smoke, finish.
# Dry run by default; each step can be re-run (--from). back.sh goes back. Runbook: infra/deploy/azure/postgres/README.md.
# Usage: bash infra/deploy/azure/pg-managed/switch.sh [--apply] [--from <step> | --step <step>] [--list]
set -euo pipefail
source "$(dirname "$0")/common.sh"
STEPS=(preflight pod freeze read-only copy point thaw smoke finish)
MAX_REHEARSAL_DAYS=${MAX_REHEARSAL_DAYS:-7}
GATE_WAIT=${GATE_WAIT:-120}
others_sql="FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()
  AND coalesce(application_name, '') <> 'pg-managed-copy'"
services_sql="$others_sql AND usename IN ('jeffi_app', 'app_user')"

step_preflight() {
  local t passed n
  preflight_common
  need gh
  t=$(flagship_db_target)
  echo "   FLAGSHIP_DB: $t"
  [ "$t" = pod ] || step_done thaw || die "the target is already $t: back.sh first, if that is what you want"
  passed=$(find "$BACKUPS" -maxdepth 2 -path '*/pg-managed-rehearse-*/passed' -mtime "-$MAX_REHEARSAL_DAYS" 2>/dev/null | sort | tail -1 || true)
  if [ -n "$passed" ]; then echo "   rehearsal passed: $(dirname "$passed") ($(cat "$passed"))"
  else gate "no rehearsal passed in the last $MAX_REHEARSAL_DAYS days (rehearse.sh --apply)"; fi
  [ -n "$(kget deploy "$CTRL" -o jsonpath='{.spec.template.spec.containers[0].env[?(@.name=="DB_SSL_CA_AZURE")].name}' 2>/dev/null)" ] ||
    gate "the controller has no DB_SSL_CA_AZURE: release the Azure overlay with the managed server's roots first"
  kget configmap azure-db-roots -o name >/dev/null 2>&1 || gate "no ConfigMap azure-db-roots in jeffi: release the Azure overlay first"
  [ -z "$(secret_ids_missed)" ] || [ "${MISSED_OK:-0}" = 1 ] ||
    gate "kv-sync.sh --azure-db would leave a secret the platform reads (above); add it to AZ_DB_SECRETS, or MISSED_OK=1 if it holds no database URL"
  n=$(cd "$REPO" && gh run list --workflow ci.yml --limit 30 --json status --jq '[.[] | select(.status != "completed")] | length' 2>/dev/null || echo '?')
  [ "$n" = 0 ] || [ "${CI_OK:-0}" = 1 ] || gate "$n CI run(s) not completed (or gh could not tell): a release must not run during the switch (CI_OK=1 once checked)"
  if [ -s "$BACKUPS/freeze-state.txt" ]; then gate "$BACKUPS/freeze-state.txt exists: a release window is frozen"; fi
  reach_from_store_nodes || gate "a store node does not reach the managed server: the stores would lose their database"
}

step_pod() {
  local c
  pod_up live
  if dry "would check both servers from $POD"; then return 0; fi
  pod_checks
  c=$(pod_q managed postgres "SELECT coalesce(shobj_description(oid, 'pg_database'), '-') FROM pg_database WHERE datname = 'jeffi_stores'")
  case $c in
    '') echo "   no jeffi_stores on the managed server yet" ;;
    "pg-managed: restoring "*) echo "   jeffi_stores on the managed server is an unfinished copy ($c): the copy replaces it" ;;
    *) die "jeffi_stores on the managed server is not a copy this switch may replace ($c)" ;;
  esac
}

step_freeze() {
  local st=$RUN_DIR/freeze-state.txt
  if frozen; then echo "   already frozen by this run ($(state frozen_at)): completing it"; finish_freeze "$st"; return 0; fi
  if dry "would stop every writer: the jeffi Deployments but Redis, every store's, and the jeffi CronJobs (freeze.sh)"; then return 0; fi
  confirm_typed freeze "stop every writer for about 15 minutes: the platform, every store and the CronJobs"
  note frozen_at "$(date -u +%FT%TZ)"
  freeze on || { echo "   freeze.sh stopped half way: completing it" >&2; finish_freeze "$st"; }
}

read_only_on() { printf '%s\n' "ALTER SYSTEM SET default_transaction_read_only = on;" "SELECT pg_reload_conf();" | pod_sql pod postgres >/dev/null; }
step_read_only() {
  local i left ro
  if dry "would set default_transaction_read_only on the pod and wait up to ${GATE_WAIT}s for its sessions to end"; then return 0; fi
  frozen || die "not frozen: run --from freeze"
  ensure_pod
  again read_only_on
  ro=$(again pod_q pod jeffi_stores 'SHOW default_transaction_read_only') || die "the pod did not answer"
  [ "$ro" = on ] || die "the pod did not turn read-only"
  note read_only_at "$(date -u +%FT%TZ)"
  echo "   the pod is read-only"
  left=$(again pod_q pod postgres "SELECT count(*) $others_sql") i=0
  while [ "$left" != 0 ] && [ $i -lt "$GATE_WAIT" ]; do
    sleep 5; i=$((i + 5))
    left=$(again pod_q pod postgres "SELECT count(*) $others_sql")
  done
  if [ "$left" != 0 ] && [ "${TERMINATE:-0}" = 1 ]; then
    pod_q pod postgres "SELECT count(pg_terminate_backend(pid)) $others_sql" | sed 's/^/   terminated: /'
    sleep 2
    left=$(pod_q pod postgres "SELECT count(*) $others_sql")
  fi
  if [ "$left" != 0 ]; then
    pod_q pod postgres "SELECT pid || ' ' || usename || ' ' || coalesce(nullif(application_name, ''), '-') || ' ' || coalesce(host(client_addr), 'socket') || ' ' || state $others_sql" | sed 's/^/   still connected: /'
    die "sessions still on the pod after ${GATE_WAIT}s: find their owner, or TERMINATE=1 --from read-only"
  fi
  echo "   no other session on the pod"
}

step_copy() {
  local ro
  if $APPLY; then
    frozen || die "not frozen: run --from freeze"
    ensure_pod
    ro=$(again pod_q pod jeffi_stores 'SHOW default_transaction_read_only') || die "the pod did not answer"
    [ "$ro" = on ] || die "the pod is not read-only: run --from read-only"
  fi
  copy_and_compare switch pod jeffi_stores managed jeffi_stores live restoring
}

# The backup's login at the managed server. A password read that fails stops it: printf "$(...)" sent an empty one.
backup_secret() {
  local pw
  pw=$(kv_value pg-managed-admin-password) && [ -n "$pw" ] || return 1
  printf %s "$pw" | kc create secret generic flagship-db-backup --from-literal=host="$MANAGED_HOST" \
    --from-literal=username="$ADMIN" --from-file=password=/dev/stdin --dry-run=client -o yaml |
    kc apply --server-side --field-manager=pg-managed --force-conflicts -f - >/dev/null
}
step_point() {
  if $APPLY; then
    grep -q '^PASSED' "$RUN_DIR/switch/compare.txt" 2>/dev/null || die "the copy has not passed its compare: run --from copy"
    confirm_typed point "point Key Vault at the managed server ($MANAGED_HOST): the target, the services' URLs and the backup"
  fi
  if $APPLY; then kv_set_target managed; else echo "   would set $FLAGSHIP_DB_SECRET=managed (now: $(kv_target))"; fi
  if $APPLY; then kv_point_db managed | sed 's/^/   /'; else kv_sync_db managed | sed 's/^/   /'; fi
  if dry "would point the backup CronJob at the managed server (Secret flagship-db-backup) and mark jeffi_stores there live"; then return 0; fi
  ensure_pod
  again backup_secret
  echo "   flagship-db-backup: the 4-hourly backup dumps $MANAGED_HOST"
  again pod_q managed postgres "COMMENT ON DATABASE jeffi_stores IS 'pg-managed: live $RUN_ID'"
  note pointed_at "$(date -u +%FT%TZ)"
}

step_thaw() {
  local st=$RUN_DIR/freeze-state.txt from to
  if dry "would start the platform (it reads the new URLs at boot), re-apply each store's copied secrets, then start the stores and CronJobs"; then return 0; fi
  [ -s "$st" ] || st=$(ls -t "$RUN_DIR"/freeze-state.txt.done-* 2>/dev/null | head -1 || true)
  [ -n "$st" ] || die "no freeze record in $RUN_DIR"
  # A point cut half way leaves the target set and some services' URLs not: only a finished point lets thaw start.
  step_done point || die "point has not finished in this run: run --from point"
  again kv_is managed || die "Key Vault does not point at the managed server: run --from point"
  confirm_typed thaw "start everything on the managed server; from now on going back means a second freeze (back.sh)"
  [ -n "$(state thaw_started_at)" ] || note thaw_started_at "$(date -u +%FT%TZ)"
  thaw_platform "$st"
  reconcile_stores
  if frozen; then again freeze off; fi
  note thawed_at "$(date -u +%FT%TZ)"
  from=$(state frozen_at) to=$(state thawed_at)
  echo "   writes stopped at $from, back at $to"
}

step_smoke() {
  local bad=0 job=pg-managed-backup-$RUN_ID
  if dry "would run smoke.sh per service, check that the services use the managed server and none the pod, and run one backup"; then return 0; fi
  ensure_pod
  smoke_all || bad=1
  echo "   sessions on the managed server (role, application: sessions):"
  pod_q managed postgres "SELECT usename || ', ' || coalesce(nullif(application_name, ''), '-') || ': ' || count(*) $others_sql GROUP BY usename, application_name ORDER BY 1" | sed 's/^/     /'
  [ "$(pod_q managed postgres "SELECT count(*) $services_sql")" != 0 ] || { echo "   no service is connected to the managed server" >&2; bad=1; }
  if [ "$(pod_q pod postgres "SELECT count(*) $services_sql")" != 0 ]; then
    pod_q pod postgres "SELECT usename || ' ' || coalesce(nullif(application_name, ''), '-') || ' ' || coalesce(host(client_addr), 'socket') $services_sql" | sed 's/^/   still on the pod: /'
    bad=1
  fi
  pod_q pod postgres "SELECT usename || ' ' || coalesce(nullif(application_name, ''), '-') || ': ' || count(*) $others_sql AND usename NOT IN ('jeffi_app', 'app_user') GROUP BY usename, application_name" | sed 's/^/   (other sessions on the pod, read-only: /; s/$/)/'
  kget job "$job" -o name >/dev/null 2>&1 || kc create job "$job" --from=cronjob/flagship-postgres-backup >/dev/null
  if kc wait --for=condition=complete "job/$job" --timeout=900s >/dev/null; then
    kc logs "job/$job" -c upload --tail=2 | sed 's/^/   backup: /'
  else
    echo "   the backup job did not complete: kubectl -n jeffi logs job/$job --all-containers" >&2; bad=1
  fi
  [ $bad = 0 ] || die "smoke found problems (above). The services already run on the managed server: fix forward, or back.sh"
  echo "   smoke passed"
}

step_finish() {
  if dry "would delete $POD and write the summary"; then return 0; fi
  pod_down
  {
    echo "switch $RUN_ID: writes stopped $(state frozen_at), back $(state thawed_at), on $MANAGED_HOST"
    echo "back.sh is lossless only before thaw ($(state thaw_started_at)); since then it copies the managed data back under a second freeze"
    echo "the pod stays read-only and untouched until the retire step (infra/deploy/azure/postgres/README.md, Afterwards)"
  } | tee "$RUN_DIR/summary.txt" | sed 's/^/   /'
}

main "$@"

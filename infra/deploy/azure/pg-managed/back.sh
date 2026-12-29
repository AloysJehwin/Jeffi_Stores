#!/bin/bash
# Back to the pod after switch.sh (its last run, or SWITCH_RUN=<id>). The pod and its disk stay as the switch left
# them, read-only, until the retire step. Lossless while no writer ran on the managed server (the switch stopped
# before thaw): Key Vault back, the pod writable, thaw. After thaw, the managed data is copied back under a second
# freeze (into jeffi_stores_back, compared, swapped in; the pod's pre-switch database kept as jeffi_stores_presw_<id>);
# LOSE_WRITES=1 skips that copy and loses the writes made since thaw (typed). Dry run by default.
# Usage: bash infra/deploy/azure/pg-managed/back.sh [--apply] [--from <step> | --step <step>] [--list]
set -euo pipefail
source "$(dirname "$0")/common.sh"
STEPS=(status pod freeze writable copy-back point-back thaw smoke finish)
SW_ID=${SWITCH_RUN:-$(cat "$SWITCH_CURRENT" 2>/dev/null || true)}
SW_DIR=$BACKUPS/pg-managed-switch-$SW_ID
others_sql="FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()
  AND coalesce(application_name, '') <> 'pg-managed-copy'"
services_sql="$others_sql AND usename IN ('jeffi_app', 'app_user')"

# lossless: no writer has run on the managed server; copy: copy its data back; lose: go back without it.
path() { state path; }
freeze_file() { if [ "$(path)" = lossless ]; then echo "$SW_DIR/freeze-state.txt"; else echo "$RUN_DIR/freeze-state.txt"; fi; }

step_status() {
  local started p
  if [ -z "$SW_ID" ] || [ ! -d "$SW_DIR" ]; then
    gate "no switch run to go back from ($SWITCH_CURRENT, or SWITCH_RUN=<id>)"
    echo "   (dry run: the walk-through below takes the longest way, a copy back)"; note path copy; return 0
  fi
  echo "   switch run $SW_ID: steps done: $(cut -d' ' -f1 "$SW_DIR/done.txt" 2>/dev/null | tr '\n' ' ')"
  echo "   Key Vault target now: $(kv_target)"
  started=$(state thaw_started_at "$SW_DIR")
  if [ -z "$started" ]; then
    p=lossless
    echo "   no writer has run on the managed server: going back loses nothing"
    frozen "$SW_DIR/freeze-state.txt" || die "the switch never thawed, yet holds no freeze: look at $SW_DIR before going on"
  elif [ "${LOSE_WRITES:-0}" = 1 ]; then
    p=lose
    echo "   writers have run on the managed server since $started: LOSE_WRITES=1 goes back without their writes"
  else
    p=copy
    echo "   writers have run on the managed server since $started: their data is copied back under a second freeze"
  fi
  if $APPLY && [ "$p" = lose ]; then
    confirm_typed lose-writes "go back to the pod without the writes made on the managed server since $started (they stay in its abandoned copy)"
  fi
  note path "$p"
  note switch_run "$SW_ID"
}

step_pod() {
  pod_up live
  if dry "would show both servers' state from $POD"; then return 0; fi
  echo "   pod: read-only $(pod_q pod postgres 'SHOW default_transaction_read_only'), databases: $(pod_q pod postgres "SELECT string_agg(datname, ', ' ORDER BY datname) FROM pg_database WHERE NOT datistemplate")"
  echo "   managed jeffi_stores: $(pod_q managed postgres "SELECT coalesce(shobj_description(oid, 'pg_database'), '-') FROM pg_database WHERE datname = 'jeffi_stores'")"
}

step_freeze() {
  if dry "would stop every writer again, unless the switch's freeze still holds"; then return 0; fi
  case $(path) in
    lossless) echo "   the switch's freeze still holds" ;;
    *)
      if frozen; then echo "   already frozen by this run; applying its record again"; refreeze "$RUN_DIR/freeze-state.txt"; return 0; fi
      confirm_typed freeze "stop every writer again, for the way back"
      note frozen_at "$(date -u +%FT%TZ)"
      freeze on ;;
  esac
}

step_writable() {
  local i=0 left
  if dry "would wait for the managed server's sessions to end, make the pod writable and set the services' passwords there from Key Vault"; then return 0; fi
  frozen "$(freeze_file)" || die "not frozen: run --from freeze"
  ensure_pod
  left=$(pod_q managed postgres "SELECT count(*) $services_sql")
  while [ "$left" != 0 ] && [ $i -lt 120 ]; do sleep 5; i=$((i + 5)); left=$(pod_q managed postgres "SELECT count(*) $services_sql"); done
  [ "$left" = 0 ] || [ "$(path)" = lossless ] || die "sessions still on the managed server: find their owner first"
  printf '%s\n' "SET default_transaction_read_only = off;" "ALTER SYSTEM RESET default_transaction_read_only;" \
    "SELECT pg_reload_conf();" | pod_sql pod postgres >/dev/null
  [ "$(pod_q pod postgres 'SHOW default_transaction_read_only')" = off ] || die "the pod is still read-only"
  echo "   the pod takes writes again"
  # Key Vault holds the services' passwords: one rotated on the managed server since the switch is set here too.
  lib_run pod 'az_db; umask 077; d=$(mktemp -d); on_exit "rm -rf $d"
    for r in app_user:pg-app-password jeffi_app:pg-jeffi-app-password; do
      if kv_secret "${r#*:}" > "$d/pw" 2>/dev/null && [ -s "$d/pw" ]; then
        role_password "${r%%:*}" "$d/pw"
        echo "   ${r%%:*}: password set from Key Vault"
      fi
    done'
}

step_copy_back() {
  local back
  if [ "$(path)" != copy ]; then echo "   nothing to copy ($(path))"; return 0; fi
  ensure_pod
  copy_and_compare back managed jeffi_stores pod jeffi_stores_back live back ROLES=keep
  if dry "would swap jeffi_stores_back in on the pod (jeffi_stores kept as jeffi_stores_presw_${SW_ID:-<switch run>})"; then return 0; fi
  back=$(pod_q pod postgres "SELECT count(*) FROM pg_database WHERE datname = 'jeffi_stores_back'")
  if [ "$back" = 1 ]; then
    if [ "$(pod_q pod postgres "SELECT count(*) FROM pg_database WHERE datname = 'jeffi_stores_presw_$SW_ID'")" = 0 ]; then
      pod_q pod postgres "ALTER DATABASE jeffi_stores RENAME TO jeffi_stores_presw_$SW_ID"
    else
      [ "$(pod_q pod postgres "SELECT count(*) FROM pg_database WHERE datname = 'jeffi_stores'")" = 0 ] || die "jeffi_stores, jeffi_stores_back and jeffi_stores_presw_$SW_ID all exist on the pod: sort them out by hand"
    fi
    pod_q pod postgres "ALTER DATABASE jeffi_stores_back RENAME TO jeffi_stores"
  fi
  case $(pod_q pod postgres "SELECT coalesce(shobj_description(oid, 'pg_database'), '-') FROM pg_database WHERE datname = 'jeffi_stores'") in
    "pg-managed: back "*) echo "   jeffi_stores on the pod is the managed data; the pre-switch one is jeffi_stores_presw_$SW_ID" ;;
    *) die "jeffi_stores on the pod is not the copy back" ;;
  esac
}

step_point_back() {
  if $APPLY; then confirm_typed back "point Key Vault back at the pod: the target, the services' URLs and the backup"; kv_set_target pod
  else echo "   would set $FLAGSHIP_DB_SECRET=pod (now: $(kv_target))"; fi
  kv_sync_db pod | sed 's/^/   /'
  if dry "would point the backup back at the pod (delete Secret flagship-db-backup) and rename the managed jeffi_stores to jeffi_stores_abandoned_$RUN_ID"; then return 0; fi
  ensure_pod
  kc delete secret flagship-db-backup --ignore-not-found >/dev/null
  echo "   the 4-hourly backup dumps the pod again"
  # Kept, not dropped: on the lose-writes path it alone holds what was written there. A later switch starts clean.
  if [ "$(pod_q managed postgres "SELECT count(*) FROM pg_database WHERE datname = 'jeffi_stores'")" = 1 ]; then
    pod_q managed postgres "COMMENT ON DATABASE jeffi_stores IS 'pg-managed: abandoned $RUN_ID'"
    pod_q managed postgres "ALTER DATABASE jeffi_stores RENAME TO jeffi_stores_abandoned_$RUN_ID"
    echo "   the managed jeffi_stores is now jeffi_stores_abandoned_$RUN_ID"
  fi
  note pointed_back_at "$(date -u +%FT%TZ)"
}

step_thaw() {
  local st
  if dry "would start the platform, re-apply the stores' copied secrets, then start the stores and CronJobs"; then return 0; fi
  st=$(freeze_file)
  [ -s "$st" ] || st=$(ls -t "$st".done-* 2>/dev/null | head -1 || true)
  [ -n "$st" ] || die "no freeze record ($(freeze_file))"
  [ "$(kv_target)" = pod ] || die "Key Vault does not point at the pod: run --from point-back"
  [ "$(pod_q pod postgres 'SHOW default_transaction_read_only')" = off ] || die "the pod is read-only: run --from writable"
  confirm_typed thaw "start everything on the pod again"
  thaw_platform "$st"
  reconcile_stores
  if frozen "$(freeze_file)"; then freeze off "$(freeze_file)"; fi
  note thawed_at "$(date -u +%FT%TZ)"
}

step_smoke() {
  local bad=0 job=pg-managed-backup-back-$RUN_ID
  if dry "would run smoke.sh per service, check that the services use the pod and none the managed server, and run one backup"; then return 0; fi
  ensure_pod
  smoke_all || bad=1
  [ "$(pod_q pod postgres "SELECT count(*) $services_sql")" != 0 ] || { echo "   no service is connected to the pod" >&2; bad=1; }
  if [ "$(pod_q managed postgres "SELECT count(*) $services_sql")" != 0 ]; then
    pod_q managed postgres "SELECT usename || ' ' || coalesce(nullif(application_name, ''), '-') $services_sql" | sed 's/^/   still on the managed server: /'
    bad=1
  fi
  kget job "$job" -o name >/dev/null 2>&1 || kc create job "$job" --from=cronjob/flagship-postgres-backup >/dev/null
  kc wait --for=condition=complete "job/$job" --timeout=900s >/dev/null || { echo "   the backup job did not complete" >&2; bad=1; }
  [ $bad = 0 ] || die "smoke found problems (above)"
  echo "   smoke passed"
}

step_finish() {
  if dry "would delete $POD and write the summary"; then return 0; fi
  pod_down
  {
    echo "back $RUN_ID ($(path)): on the pod again since $(state thawed_at)"
    echo "the managed server keeps jeffi_stores_abandoned_$RUN_ID, still runs and bills: stop it (az postgres flexible-server stop -g $AZ_RG -n $PG_SERVER; it starts again by itself after 7 days) or delete it once decided"
  } | tee "$RUN_DIR/summary.txt" | sed 's/^/   /'
}

main "$@"

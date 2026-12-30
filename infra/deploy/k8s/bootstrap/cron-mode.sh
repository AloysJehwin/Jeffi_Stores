#!/bin/bash
# Who starts the platform's scheduled jobs: the cron runner (platform/45-cron-runner.yaml), or, should it ever fail, the
# CronJobs (platform/cronjobs.yaml, a pod per run). Never both: the one in charge is stopped before the other starts.
# Every release puts the runner in charge again.
# Usage: bash infra/deploy/k8s/bootstrap/cron-mode.sh [runner|cronjobs] [--dry-run] [--yes]   (neither: who is in charge)
source "$(dirname "$0")/../db/lib.sh"
RUNNER=jeffi-stores-cron-runner
JOBS=(-l app.kubernetes.io/part-of=jeffi-cron)
k8s_tunnel

replicas() { # its replicas, or absent
  local n
  n=$(kubectl -n jeffi get deploy "$RUNNER" --ignore-not-found -o jsonpath='{.spec.replicas}') || return 1
  echo "${n:-absent}"
}
active() { kubectl -n jeffi get cronjob "${JOBS[@]}" -o jsonpath='{range .items[?(@.spec.suspend!=true)]}{.metadata.name}{"\n"}{end}' | grep -c . || true; }
suspend() { # suspend true|false
  kubectl -n jeffi get cronjob "${JOBS[@]}" -o name |
    xargs -P 8 -n 1 kubectl -n jeffi patch --type merge -p "{\"spec\":{\"suspend\":$1}}" >/dev/null
}

say "Now: the cron runner at $(replicas), $(active) CronJobs active"
MODE=''
for a in "$@"; do case $a in runner|cronjobs) MODE=$a ;; esac; done
[ -n "$MODE" ] || exit 0
if $DRY_RUN; then echo "Dry run: would put the $MODE in charge"; exit 0; fi

if [ "$MODE" = cronjobs ]; then
  confirm "Stop the cron runner and start the jobs from the CronJobs until the next release? Nothing starts for about 2 minutes."
  now=$(replicas)
  if [ "$now" != absent ]; then
    kubectl -n jeffi scale "deploy/$RUNNER" --replicas=0
    # Told to stop, it starts nothing more. A pod still listed after this hangs on a server that is gone.
    kubectl -n jeffi wait --for=delete pod -l app=cron-runner --timeout=330s || echo "   its pod is still listed: going on without it"
  fi
  # A resumed CronJob makes up a start missed in the last startingDeadlineSeconds (120): by then none of them is the runner's.
  sleep 125
  suspend false
else
  confirm "Suspend the CronJobs and put the cron runner in charge?"
  suspend true
  kubectl -n jeffi scale "deploy/$RUNNER" --replicas=1
  kubectl -n jeffi rollout status "deploy/$RUNNER" --timeout=300s
fi
say "Now: the cron runner at $(replicas), $(active) CronJobs active"

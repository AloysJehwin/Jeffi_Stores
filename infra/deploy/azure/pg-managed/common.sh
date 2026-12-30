# Shared by rehearse.sh, switch.sh and back.sh (sourced, never run directly): settings, the step driver, logging,
# the freeze. The copy pod's helpers are in copy.sh. infra/deploy/azure/postgres/README.md (The move) has the sequence.
set -euo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)
HERE=$REPO/infra/deploy/azure/pg-managed
SELF=$(cd "$(dirname "${BASH_SOURCE[1]}")" && pwd)/$(basename "${BASH_SOURCE[1]}")
NAME=$(basename "$SELF" .sh)
BOOT=$REPO/infra/deploy/k8s/bootstrap
DBLIB=$REPO/infra/deploy/k8s/db/lib.sh
source "$REPO/infra/deploy/k8s/db/target.sh"
# Always this cluster's kubeconfig: the default context is another cluster.
export KUBECONFIG=${AZ_KUBECONFIG:-$HOME/.kube/jeffi-azure.yaml} JEFFI_CLOUD=azure
AZ_RG=${AZ_RG:-jeffi-prod-cin}
PG_SERVER=${PG_SERVER:-${AZ_PG_MANAGED_HOST%%.*}}
ADMIN=${AZ_PG_ADMIN:-jeffiadmin}
CTRL=jeffi-stores-controller-service
BACKUPS=${BACKUPS_DIR:-$HOME/Documents/db-backups}
# A full run gets a new folder; --from/--step resume the last one (its id in CURRENT, or PGM_RUN=<id>).
CURRENT=$BACKUPS/pg-managed-$NAME.current
SWITCH_CURRENT=$BACKUPS/pg-managed-switch.current
SCRATCH=$(mktemp -d); chmod 700 "$SCRATCH"; trap 'rm -rf "$SCRATCH"' EXIT

ts() { date '+%Y-%m-%dT%H:%M:%S%z'; }
mode() { if $APPLY; then echo APPLY; else echo DRY; fi; }
logf() { printf '%s [%s] %s\n' "$(ts)" "$(mode)" "$*" >> "$LOG" 2>/dev/null || true; }
say() { printf '\n== %s\n' "$*"; }
die() { echo "ERROR: $*" >&2; exit 1; }
need() { local c; for c in "$@"; do command -v "$c" >/dev/null || die "missing tool: $c"; done; }
dry() { if $APPLY; then return 1; fi; echo "   (dry run: $*)"; }
# A condition the switch needs: stops an --apply run, only reported in a dry run so the walk-through goes on.
gate() { if $APPLY; then die "$*"; fi; echo "   WOULD STOP with --apply: $*" >&2; }
kc() { kubectl -n jeffi "$@"; }
kget() { kubectl --request-timeout=30s -n jeffi get "$@"; }
# A read, or a write that sets again what it set, tried 3 times 10 s apart when it fails within 5 min (a cut connection,
# not a wait of its own running out): a slow phase of the network must not end a step of the freeze. Prints the output
# of the attempt that worked. In a function the call that counts must come last: set -e does not hold inside.
again() {
  local i t out
  for i in 1 2 3; do
    t=$SECONDS
    if out=$("$@"); then
      [ -z "$out" ] || printf '%s\n' "$out"
      return 0
    fi
    [ "$i" -lt 3 ] && [ $((SECONDS - t)) -lt 300 ] || return 1
    echo "   (no answer, again in 10 s: $1 ${2:-} ${3:-})" >&2
    sleep 10
  done
}
note() { echo "$1=$2" >> "$RUN_DIR/state.txt"; }
state() { sed -n "s/^$1=//p" "${2:-$RUN_DIR}/state.txt" 2>/dev/null | tail -1; }
step_done() { grep -q "^$1 " "${2:-$RUN_DIR}/done.txt" 2>/dev/null; }

# The line as typed, without escape sequences and control characters: a scroll in tmux types arrow keys into it.
typed() { printf '%s' "$1" | LC_ALL=C sed -e $'s#\033\\[[0-?]*[ -/]*[@-~]##g' -e $'s#\033[NO][@-~]##g' | LC_ALL=C tr -d '\001-\037\177'; }

# Typed confirmation before a step that changes something live: the step's word, not a bare yes. No --yes.
confirm_typed() { # <word> <what happens>
  [ -t 0 ] || die "needs a terminal for the typed confirmation"
  echo "About to: $2"
  local a; read -r -p "Type '$1' to continue: " a
  [ "$(typed "$a")" = "$1" ] || die "not confirmed, stopped"
}

# lib.sh helpers (KV, in_cluster, role_password, ...) in a fresh bash with FLAGSHIP_DB fixed: <pod|managed> <code>
lib_run() {
  FLAGSHIP_DB=$1 OUT_DIR=$RUN_DIR bash -c 'set -euo pipefail; source "$0"; '"$2" "$DBLIB"
}
kv_value() { az keyvault secret show --vault-name "$AZ_KEY_VAULT" --name "$1" --query value -o tsv; }
kv_has() { az keyvault secret list --vault-name "$AZ_KEY_VAULT" --query "[?name=='$1'].name" -o tsv | grep -qx "$1"; }
kv_target() { az keyvault secret show --vault-name "$AZ_KEY_VAULT" --name "$FLAGSHIP_DB_SECRET" --query value -o tsv 2>/dev/null || echo pod; }
kv_is() { [ "$(kv_target)" = "$1" ]; }
kv_set_target() { # <pod|managed>: not a secret, just the switch every script reads (infra/deploy/k8s/db/target.sh)
  again az keyvault secret set --vault-name "$AZ_KEY_VAULT" --name "$FLAGSHIP_DB_SECRET" --value "$1" \
    --content-type text/plain --tags set-by="pg-managed/$NAME" run="$RUN_ID" -o none
  echo "   $FLAGSHIP_DB_SECRET=$1"
}
# The services' URLs in Key Vault for a target (kv-sync.sh --azure-db); AZ_PG_HOST unset so the target decides.
kv_sync_db() { # <pod|managed>
  if $APPLY; then env -u AZ_PG_HOST FLAGSHIP_DB="$1" bash "$REPO/infra/deploy/azure/kv-sync.sh" --azure-db --apply
  else env -u AZ_PG_HOST FLAGSHIP_DB="$1" bash "$REPO/infra/deploy/azure/kv-sync.sh" --azure-db; fi
}
# kv_sync_db --apply, then its dry run must read 'already set' for every service secret: kv-sync.sh skips a read that
# failed and exits 0, which would leave that service on the old address. Written again up to 3 times.
kv_point_db() { # <pod|managed>
  local i n out
  n=$(set -- $(sed -n 's/^AZ_DB_SECRETS="\(.*\)"$/\1/p' "$REPO/infra/deploy/azure/kv-sync.sh"); echo $#)
  for i in 1 2 3; do
    kv_sync_db "$1" || true
    out=$(env -u AZ_PG_HOST FLAGSHIP_DB="$1" bash "$REPO/infra/deploy/azure/kv-sync.sh" --azure-db 2>&1 || true)
    if [ "$(printf '%s\n' "$out" | grep -c ': already set$')" = "$n" ]; then echo "all $n service secrets point at $1"; return 0; fi
    [ "$i" = 3 ] || { echo "   (not every service secret points at $1 yet: again in 10 s)" >&2; sleep 10; }
  done
  printf '%s\n' "$out" >&2
  return 1
}
server_state() { az postgres flexible-server show -g "$AZ_RG" -n "$PG_SERVER" --query state -o tsv 2>/dev/null || true; }
image_of() { kget deploy "$1" -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true; }
# The Key Vault secret names the platform Deployments read (SM_SECRET_ID, jeffi/x -> jeffi-x), against the ones
# kv-sync.sh --azure-db rewrites: one it misses would keep the pod's address.
secret_ids_missed() {
  local all have id
  have=$(sed -n 's/^AZ_DB_SECRETS="\(.*\)"$/\1/p' "$REPO/infra/deploy/azure/kv-sync.sh")
  all=$(kget deploy -o jsonpath='{range .items[*]}{range .spec.template.spec.containers[*].env[?(@.name=="SM_SECRET_ID")]}{.value}{"\n"}{end}{end}' | sort -u)
  for id in $all; do
    id=$(printf %s "$id" | tr -c 'A-Za-z0-9-' '-')
    case " $have " in *" $id "*) ;; *) echo "$id" ;; esac
  done
}

# freeze.sh with this run's state file: on scales every app Deployment in jeffi and the stores to 0 and suspends the
# CronJobs; off restores what on recorded.
freeze() { FREEZE_STATE=${2:-$RUN_DIR/freeze-state.txt} bash "$BOOT/freeze.sh" "$1"; }
frozen() { [ -s "${1:-$RUN_DIR/freeze-state.txt}" ]; }
# What freeze.sh on recorded, applied again: a freeze that stopped half way is completed by a re-run.
refreeze() { # <state file>
  local kind ns name val
  while read -r kind ns name val; do
    case $kind in
      cronjob) again kubectl -n "$ns" patch cronjob "$name" --type merge -p '{"spec":{"suspend":true}}' >/dev/null < /dev/null ;;
      deploy) again kubectl -n "$ns" scale "deploy/$name" --replicas=0 >/dev/null < /dev/null ;;
    esac
  done < "$1"
}
# A freeze cut half way, completed. freeze.sh records the jeffi Deployments before it stops anything, so a record
# without them stopped nothing: set aside, frozen anew. A full record is applied again.
finish_freeze() { # <state file>
  if grep -q '^deploy jeffi ' "$1" 2>/dev/null; then refreeze "$1"; return; fi
  [ ! -e "$1" ] || mv "$1" "$1.partial-$(date +%H%M%S)"
  freeze on "$1"
}
# The platform first, from the freeze's record, so the stores' copied secrets are rewritten before any store starts. The
# cron runner waits for freeze off, which starts it last.
thaw_platform() { # <freeze state file>
  local kind ns name val
  while read -r kind ns name val; do
    [ "$kind" = deploy ] && [ "$ns" = jeffi ] && [ "$name" != jeffi-stores-cron-runner ] || continue
    again kc scale "deploy/$name" --replicas="${val:-1}" >/dev/null < /dev/null
    echo "   jeffi/$name: ${val:-1}"
  done < "$1"
  again kc rollout status "deploy/$CTRL" --timeout=600s < /dev/null
}
# Each store's shared objects (config and the secrets copied from Key Vault) re-applied by the running controller.
reconcile_stores() { again lib_run pod 'in_cluster reconcile_k8s "/api/internal/provisioning/reconcile-k8s?part=shared"'; }
# smoke.sh per service, at the commit its flagship Deployment runs (images are tagged local-<sha>).
smoke_all() {
  local s d img sha bad=0
  for s in controller storefront admin business messaging documents public-api mobile showcase ai-gateway; do
    [ "$s" = documents ] && d=jeffi-stores-document-service || d=jeffi-stores-$s-service
    img=$(image_of "$d")
    case $img in
      *:local-*) sha=${img##*:local-} ;;
      '') echo "   $s: no Deployment $d, skipped"; continue ;;
      *) sha=${SMOKE_SHA:-}; [ -n "$sha" ] || { echo "   $s: image $img has no local-<sha> tag; set SMOKE_SHA"; bad=1; continue; } ;;
    esac
    bash "$BOOT/smoke.sh" "$sha" "$s" || bad=1
  done
  return $bad
}

# Driver: STEPS and step_<name> (dashes as underscores) come from the caller. Each step runs in its own bash so
# `set -e` holds inside it. --apply changes things; without it every step only reads and says what it would do.
usage() { sed -n '2,/^set -euo/p' "$SELF" | sed '$d; s/^# \{0,1\}//'; }
main() {
  APPLY=${PGM_APPLY:-false}
  if [ "${1:-}" = __step ]; then
    RUN_DIR=${PGM_RUN_DIR:?} RUN_ID=${PGM_RUN_ID:?} LOG=${PGM_RUN_DIR:?}/log.txt
    "step_${2//-/_}"; exit 0
  fi
  local only='' from='' s run=() on=false
  while [ $# -gt 0 ]; do case $1 in
    --apply) APPLY=true ;;
    --step) only=${2:?--step <name>}; shift ;;
    --from) from=${2:?--from <name>}; shift ;;
    --list) printf '%s\n' "${STEPS[@]}"; exit 0 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown argument $1 (--help)" ;;
  esac; shift; done
  [ -z "$only" ] || [ -z "$from" ] || die "--step and --from are exclusive"
  for s in $only $from; do printf '%s\n' "${STEPS[@]}" | grep -qx "$s" || die "unknown step $s (--list)"; done
  for s in "${STEPS[@]}"; do
    if [ -n "$only" ]; then
      if [ "$s" = "$only" ]; then run+=("$s"); fi
    elif [ -n "$from" ]; then
      if [ "$s" = "$from" ]; then on=true; fi
      if $on; then run+=("$s"); fi
    else run+=("$s"); fi
  done
  if $APPLY; then
    mkdir -p "$BACKUPS"
    if [ -n "$only$from" ]; then
      RUN_ID=${PGM_RUN:-$(cat "$CURRENT" 2>/dev/null || true)}
      [ -n "$RUN_ID" ] || die "no earlier $NAME run to resume (PGM_RUN=<id> names one)"
    else
      RUN_ID=${PGM_RUN:-$(date +%Y%m%d-%H%M%S)}
    fi
    RUN_DIR=$BACKUPS/pg-managed-$NAME-$RUN_ID
    mkdir -p "$RUN_DIR"; chmod 700 "$RUN_DIR"
    echo "$RUN_ID" > "$CURRENT"
  else
    RUN_ID=dry-$(date +%H%M%S) RUN_DIR=$SCRATCH/run
    mkdir -p "$RUN_DIR"
  fi
  LOG=$RUN_DIR/log.txt
  export PGM_APPLY=$APPLY PGM_RUN_DIR=$RUN_DIR PGM_RUN_ID=$RUN_ID
  echo "$NAME.sh: $(mode) run $RUN_ID, steps: ${run[*]}."
  if $APPLY; then echo "Folder: $RUN_DIR"; else echo "Dry run: reads only. Nothing changes without --apply."; fi
  local t0 rc
  for s in "${run[@]}"; do
    say "$s"; logf "$s start"; t0=$(date +%s); rc=0
    bash "$SELF" __step "$s" || rc=$?
    if [ $rc != 0 ]; then
      logf "$s FAILED (exit $rc, $(($(date +%s) - t0))s)"
      echo "Stopped at $s. Fix it, then re-run with --from $s$($APPLY && echo ' --apply')." >&2; exit 1
    fi
    logf "$s ok ($(($(date +%s) - t0))s)"
    if $APPLY; then echo "$s $(ts) $(($(date +%s) - t0))s" >> "$RUN_DIR/done.txt"; fi
  done
  echo; echo "Done.$($APPLY && echo " Folder: $RUN_DIR")"
}
source "$HERE/copy.sh"

# Read-only checks every run of the move starts with (switch.sh adds its own).
preflight_common() {
  local st ext missed acct
  need az kubectl python3 tar
  az account show --query name -o tsv >/dev/null || die "az is not signed in (az login)"
  kget ns jeffi -o name >/dev/null || die "the cluster does not answer (KUBECONFIG=$KUBECONFIG; on the tailnet?)"
  st=$(server_state)
  echo "   managed server $PG_SERVER: ${st:-not found}"
  [ "$st" = Ready ] || die "$PG_SERVER is not Ready: create it first (infra/deploy/azure/postgres/apply.sh --apply)"
  az postgres flexible-server show -g "$AZ_RG" -n "$PG_SERVER" -o tsv \
    --query "join(' ', ['PostgreSQL', version, sku.name, to_string(storage.storageSizeGb), 'GiB, maintenance day', to_string(maintenanceWindow.dayOfWeek), to_string(maintenanceWindow.startHour), 'UTC'])" | sed 's/^/   /'
  ext=$(az postgres flexible-server parameter show -g "$AZ_RG" -s "$PG_SERVER" -n azure.extensions --query value -o tsv)
  echo "   extensions allowed there: $ext"
  for s in pg-admin-password pg-managed-admin-password pg-app-password; do
    kv_has "$s" || die "$s is not in $AZ_KEY_VAULT"
  done
  if kv_has pg-jeffi-app-password; then echo "   logins checked: app_user, jeffi_app"; else echo "   logins checked: app_user (no pg-jeffi-app-password)"; fi
  kget secret flagship-postgres-tls -o name >/dev/null || die "no flagship-postgres-tls (the pod's CA) in jeffi"
  missed=$(secret_ids_missed)
  [ -z "$missed" ] || echo "   WARNING: kv-sync.sh --azure-db does not rewrite these Key Vault secrets the platform reads: $missed (add any that holds a database URL to AZ_DB_SECRETS)" >&2
  acct=$(kget configmap azure-identity -o jsonpath='{.data.PG_BACKUP_STORAGE_ACCOUNT}' 2>/dev/null || true)
  [ -z "$acct" ] || az storage blob list --auth-mode login --account-name "$acct" -c pg-backups --prefix flagship/ --num-results '*' \
      --query "[?ends_with(name, '.dump')].[name, properties.lastModified]" -o tsv 2>/dev/null | sort | tail -1 |
    sed 's/^/   newest backup: /' || echo "   (this login may not list $acct; the pod's own identity downloads the backup)"
}

# What only a database session tells, from the copy pod: versions, the databases on the pod (only jeffi_stores
# moves), extensions the managed server must allow, room for the copy, who is connected.
pod_checks() {
  local ext allowed e dbs size gb
  echo "   pod: PostgreSQL $(pod_q pod postgres 'SHOW server_version')"
  echo "   managed: PostgreSQL $(pod_q managed postgres 'SHOW server_version'), max_connections $(pod_q managed postgres 'SHOW max_connections')"
  dbs=$(pod_q pod postgres "SELECT string_agg(datname || ' (' || pg_size_pretty(pg_database_size(oid)) || ')', ', ' ORDER BY datname)
    FROM pg_database WHERE NOT datistemplate AND datname <> 'postgres'")
  echo "   databases on the pod: $dbs"
  case ", $dbs" in *", jeffi_stores ("*) ;; *) die "no jeffi_stores on the pod" ;; esac
  if [ "$(pod_q pod postgres "SELECT count(*) FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres', 'jeffi_stores')")" != 0 ]; then
    echo "   WARNING: only jeffi_stores moves; the others stay on the pod and go with it at the retire step" >&2
  fi
  allowed=",$(pod_q managed postgres 'SHOW azure.extensions' | tr -d ' ' | tr 'A-Z' 'a-z'),"
  ext=$(pod_q pod jeffi_stores "SELECT string_agg(extname || ' ' || extversion, ', ' ORDER BY extname) FROM pg_extension WHERE extname <> 'plpgsql'")
  for e in $(pod_q pod jeffi_stores "SELECT extname FROM pg_extension WHERE extname <> 'plpgsql' ORDER BY 1"); do
    case $allowed in *",$e,"*) ;; *) die "extension $e is used on the pod but not allowed on the managed server (admin-service/database/extensions.sql, infra/deploy/azure/postgres)" ;; esac
  done
  echo "   extensions on the pod: $ext"
  size=$(pod_q pod postgres "SELECT pg_database_size('jeffi_stores')")
  gb=$(az postgres flexible-server show -g "$AZ_RG" -n "$PG_SERVER" --query storage.storageSizeGb -o tsv)
  echo "   jeffi_stores: $((size / 1048576)) MiB; managed storage ${gb} GiB"
  [ $((size * 3 / 1073741824)) -lt "$gb" ] || echo "   WARNING: less than three times the database's size free on the managed server" >&2
  echo "   connected to the pod now (role, application, client: sessions):"
  pod_q pod postgres "SELECT usename || ', ' || coalesce(nullif(application_name, ''), '-') || ', ' || coalesce(host(client_addr), 'socket') || ': ' || count(*)
    FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid() GROUP BY usename, application_name, client_addr ORDER BY 1" | sed 's/^/     /'
}

# From every node that runs a store pod (the AWS nodes reach the VNet through the core's Tailscale route): the
# managed server's name resolves, it answers on 5432 and its certificate verifies. A short pod per node, then deleted.
reach_from_store_nodes() {
  local ns nodes='' node i=0 bad=0 ca out phase t
  for ns in $(kubectl get ns -l jeffi.io/tier=tenant -o jsonpath='{.items[*].metadata.name}'); do
    nodes="$nodes $(kubectl -n "$ns" get pods --field-selector=status.phase=Running -o jsonpath='{.items[*].spec.nodeName}')"
  done
  nodes=$(echo "$nodes" | tr ' ' '\n' | grep . | sort -u | tr '\n' ' ' | sed 's/ $//' || true)
  [ -n "$nodes" ] || { echo "   no store pod running: nothing to check"; return 0; }
  if dry "would check $MANAGED_HOST:5432 (DNS, route, TLS verify-full) from $nodes"; then return 0; fi
  ca=$(sed 's/^/            /' "$REPO/infra/deploy/k8s/overlays/azure/azure-db-roots.crt")
  for node in $nodes; do
    i=$((i + 1))
    kc delete pod "pg-managed-reach-$i" --ignore-not-found --wait=true >/dev/null 2>&1 || true
    kc apply -f - >/dev/null <<YAML
apiVersion: v1
kind: Pod
metadata: { name: pg-managed-reach-$i, namespace: jeffi, labels: { app: pg-managed-reach } }
spec:
  restartPolicy: Never
  nodeName: $node
  tolerations: [{ operator: Exists }]
  automountServiceAccountToken: false
  securityContext: { seccompProfile: { type: RuntimeDefault } }
  containers:
    - name: check
      image: postgres:16-alpine
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
      command: [sh, -c, 'printf "%s\n" "\$CA" > /tmp/ca.crt; pg_isready -t 15 -d "host=$MANAGED_HOST port=5432 dbname=postgres sslmode=verify-full sslrootcert=/tmp/ca.crt"']
      env:
        - name: CA
          value: |
$ca
      resources: { requests: { cpu: 10m, memory: 32Mi }, limits: { memory: 128Mi } }
YAML
    for t in $(seq 1 40); do
      phase=$(kget pod "pg-managed-reach-$i" -o jsonpath='{.status.phase}' 2>/dev/null || true)
      case $phase in Succeeded|Failed) break ;; esac
      sleep 3
    done
    out=$(kc logs "pg-managed-reach-$i" 2>/dev/null | tail -1)
    if [ "$phase" = Succeeded ]; then echo "   $node: $out"
    else echo "   $node: FAILED ${out:-no answer} (tailnet route and rule: infra/deploy/azure/postgres/README.md, Reaching the server)" >&2; bad=1; fi
    kc delete pod "pg-managed-reach-$i" --ignore-not-found --wait=false >/dev/null 2>&1 || true
  done
  return $bad
}

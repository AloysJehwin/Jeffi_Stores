# The copy pod (sourced by common.sh): pg-managed-copy in jeffi on the core, which reaches the pod's Service and the
# managed server's private address, both with TLS verify-full, so no database traffic crosses the workstation. It
# holds the scripts in pod/, Azure's roots and a 0600 pgpass sent over stdin (passwords read from Key Vault as lib.sh
# does, never in argv, the environment or a log). With a backup source, an init container signs in as pg-backup (the
# backup CronJob's identity) and downloads the newest dump, or BACKUP_BLOB. A pod is tied to one run; its files
# leave it only as the text results, and pod_down deletes it with the dump and the passwords.
POD=pg-managed-copy
POD_HOST=$AZ_PG_POD_HOST
MANAGED_HOST=$AZ_PG_MANAGED_HOST
POD_CA=/tls/pod/ca.crt
MANAGED_CA=/work/azure-roots.crt
COPY_TIMEOUT_MIN=${COPY_TIMEOUT_MIN:-90}
RESULTS="done times.txt result.txt run.log source.name toc-head.txt dump-counts.txt target-counts.txt source-catalog.txt
  target-catalog.txt source-roles.txt target-roles.txt visibility.txt logins.txt non-scram.txt roles-left-out.txt
  roles-main.sql roles-optional.sql roles-optional.log db-settings.log extensions.txt restore.log target-globals.err
  target-dump.err"

pod_spec() { # <backup|live>
  local sa='' init='' token=''
  if [ "$1" = backup ]; then
    sa='serviceAccountName: pg-backup'
    init="  initContainers:
    - name: fetch
      image: mcr.microsoft.com/azure-cli:2.67.0
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
      command:
        - sh
        - -c
        - |
          set -e
          az login --service-principal -u \"\$AZURE_CLIENT_ID\" -t \"\$AZURE_TENANT_ID\" \\
            --federated-token \"\$(cat \"\$AZURE_FEDERATED_TOKEN_FILE\")\" --allow-no-subscriptions -o none
          name=\$BACKUP_BLOB
          if [ -z \"\$name\" ]; then
            name=\$(az storage blob list --auth-mode login --account-name \"\$PG_BACKUP_STORAGE_ACCOUNT\" -c pg-backups \\
              --prefix flagship/ --num-results '*' --query \"[?ends_with(name, '.dump')].name\" -o tsv | sort | tail -1)
          fi
          [ -n \"\$name\" ] || { echo 'no dump under pg-backups/flagship/'; exit 1; }
          echo \"downloading \$name\"
          az storage blob download --auth-mode login --account-name \"\$PG_BACKUP_STORAGE_ACCOUNT\" -c pg-backups \\
            -n \"\$name\" -f /work/source.dump -o none
          echo \"backup \$name\" > /work/source.name
      env:
        - { name: BACKUP_BLOB, value: '${BACKUP_BLOB:-}' }
        - { name: AZURE_TENANT_ID, valueFrom: { configMapKeyRef: { name: azure-identity, key: TENANT_ID } } }
        - { name: AZURE_CLIENT_ID, valueFrom: { configMapKeyRef: { name: azure-identity, key: PG_BACKUP_CLIENT_ID } } }
        - { name: PG_BACKUP_STORAGE_ACCOUNT, valueFrom: { configMapKeyRef: { name: azure-identity, key: PG_BACKUP_STORAGE_ACCOUNT } } }
        - { name: AZURE_FEDERATED_TOKEN_FILE, value: /var/run/secrets/azure/tokens/azure-identity-token }
      resources: { requests: { cpu: 50m, memory: 128Mi }, limits: { memory: 512Mi } }
      volumeMounts:
        - { name: work, mountPath: /work }
        - { name: azure-identity-token, mountPath: /var/run/secrets/azure/tokens, readOnly: true }"
    token="    - name: azure-identity-token
      projected:
        sources:
          - serviceAccountToken: { audience: api://AzureADTokenExchange, expirationSeconds: 3600, path: azure-identity-token }"
  fi
  cat <<YAML
apiVersion: v1
kind: Pod
metadata:
  name: $POD
  namespace: jeffi
  labels: { app: $POD, jeffi.io/db-client: 'true', jeffi.io/pg-managed-run: '$RUN_ID', jeffi.io/pg-managed-source: $1 }
spec:
  restartPolicy: Never
  activeDeadlineSeconds: 21600
  $sa
  automountServiceAccountToken: false
  securityContext: { seccompProfile: { type: RuntimeDefault } }
  nodeSelector: { jeffi.io/role: core }
$init
  containers:
    - name: pg
      image: pgvector/pgvector:pg16
      command: [sleep, '21600']
      securityContext: { allowPrivilegeEscalation: false, capabilities: { drop: [ALL] } }
      resources: { requests: { cpu: 250m, memory: 512Mi }, limits: { memory: 2Gi } }
      volumeMounts:
        - { name: work, mountPath: /work }
        - { name: pod-ca, mountPath: /tls/pod, readOnly: true }
  volumes:
    - name: work
      emptyDir: { sizeLimit: 8Gi }
    - name: pod-ca
      secret: { secretName: flagship-postgres-tls, items: [{ key: ca.crt, path: ca.crt }] }
$token
YAML
}

pod_label() { kget pod "$POD" -o "jsonpath={.metadata.labels.jeffi\\.io/pg-managed-$1}" 2>/dev/null || true; }
pod_phase() { kget pod "$POD" -o jsonpath='{.status.phase}' 2>/dev/null || true; }

# The pod for this run, created or found again (a resumed run), with its files and pgpass sent anew.
pod_up() { # <backup|live>
  local run src phase
  run=$(pod_label run) src=$(pod_label source) phase=$(pod_phase)
  if ! $APPLY; then
    if [ -n "$phase" ]; then echo "   (dry run: $POD exists: run ${run:-?}, $src source, $phase)"
    else echo "   (dry run: would start $POD on the core, $1 source$([ "$1" = backup ] && echo ", ${BACKUP_BLOB:-the newest backup}"))"; fi
    return 0
  fi
  if [ -n "$phase" ] && [ "$run" != "$RUN_ID" ]; then
    die "pod $POD of run ${run:-?} exists: another run is going, or did not clean up. When sure: kubectl -n jeffi delete pod $POD"
  fi
  if [ -n "$phase" ] && { [ "$src" != "$1" ] || [ "$phase" = Failed ] || [ "$phase" = Succeeded ]; }; then
    echo "   replacing this run's pod ($src, $phase)"; pod_down
  fi
  if [ -z "$(pod_phase)" ]; then
    pod_spec "$1" | kc apply -f - >/dev/null
    echo "   $POD started ($1 source)"
  fi
  if ! kc wait --for=condition=Ready "pod/$POD" --timeout=900s >/dev/null; then
    [ "$1" != backup ] || kc logs "$POD" -c fetch --tail=20 2>/dev/null | sed 's/^/   fetch: /' >&2 || true
    die "$POD is not Ready (kubectl -n jeffi describe pod $POD)"
  fi
  [ "$1" != backup ] || kc logs "$POD" -c fetch --tail=3 2>/dev/null | sed 's/^/   fetch: /' || true
  pod_files
  pod_pgpass
}
# A resumed step finds this run's pod again (of that source, when given), or starts it anew: it ends after 6 hours. A
# read that fails is tried again, never taken for a missing pod (pod_up would send the scripts into a running copy).
pod_info() { kget pod "$POD" --ignore-not-found -o 'jsonpath={.status.phase} {.metadata.labels.jeffi\.io/pg-managed-run} {.metadata.labels.jeffi\.io/pg-managed-source}'; }
ensure_pod() { # [backup|live]
  local p
  $APPLY || return 0
  p=$(again pod_info) || die "the cluster did not say whether $POD runs"
  case "$p " in "Running $RUN_ID ${1:-}"*) return 0 ;; esac
  pod_up "${1:-live}"
}
pod_down() {
  kc delete pod "$POD" --ignore-not-found --wait=true --timeout=120s >/dev/null 2>&1 || true
}

pod_files() {
  local d=$SCRATCH/podfiles n
  rm -rf "$d"; mkdir -p "$d"
  cp "$HERE"/pod/run.sh "$HERE"/pod/*.pl "$HERE"/pod/*.sql "$d/"
  cp "$REPO/infra/deploy/k8s/overlays/azure/azure-db-roots.crt" "$d/azure-roots.crt"
  # End with output: kubectl may drop a short stdin when the command prints nothing. --no-same-owner: the pod
  # runs without CAP_CHOWN, so root's default of keeping this Mac's uid fails.
  n=$(COPYFILE_DISABLE=1 tar -C "$d" -cf - . |
    kc exec -i "$POD" -c pg -- sh -c 'tar --no-same-owner --warning=no-unknown-keyword -C /work -xf - && ls /work/*.sh /work/*.pl /work/*.sql /work/*.crt | wc -l')
  [ "$n" -ge 6 ] || die "the scripts did not reach $POD ($n files)"
}
# pgpass: each admin keyed by its host, the services' logins for any host (the move copies their verifiers).
pod_pgpass() {
  local f=$SCRATCH/pgpass n want=2 pw
  esc() { sed 's/[\\:]/\\&/g'; }
  (umask 077; : > "$f")
  pw=$(kv_value pg-admin-password | esc) || die "pg-admin-password is not readable in $AZ_KEY_VAULT"
  printf '%s:5432:*:%s:%s\n' "$POD_HOST" "$ADMIN" "$pw" >> "$f"
  pw=$(kv_value pg-managed-admin-password | esc) || die "pg-managed-admin-password is not readable in $AZ_KEY_VAULT"
  printf '%s:5432:*:%s:%s\n' "$MANAGED_HOST" "$ADMIN" "$pw" >> "$f"
  LOGIN_CHECK=''
  for u in app_user:pg-app-password jeffi_app:pg-jeffi-app-password; do
    kv_has "${u#*:}" || continue
    pw=$(kv_value "${u#*:}" | esc)
    printf '*:5432:*:%s:%s\n' "${u%%:*}" "$pw" >> "$f"
    LOGIN_CHECK="$LOGIN_CHECK ${u%%:*}"; want=$((want + 1))
  done
  pw=''
  n=$(kc exec -i "$POD" -c pg -- sh -c 'umask 077; cat > /work/pgpass && wc -l < /work/pgpass' < "$f")
  rm -f "$f"
  [ "$n" = "$want" ] || die "the password file did not reach $POD ($n of $want lines)"
  echo "$LOGIN_CHECK" > "$RUN_DIR/login-check.txt"
}

pod_ci() { # <pod|managed> <db>
  case $1 in
    pod) echo "host=$POD_HOST port=5432 dbname=$2 user=$ADMIN sslmode=verify-full sslrootcert=$POD_CA" ;;
    managed) echo "host=$MANAGED_HOST port=5432 dbname=$2 user=$ADMIN sslmode=verify-full sslrootcert=$MANAGED_CA" ;;
    *) die "pod_ci: pod or managed, not $1" ;;
  esac
}
# psql in the copy pod as that server's admin: pod_q <target> <db> <sql> prints rows (-At); pod_sql takes SQL on stdin.
pod_q() {
  kc exec "$POD" -c pg -- env PGPASSFILE=/work/pgpass PGAPPNAME=pg-managed-copy \
    psql -X -q -At -v ON_ERROR_STOP=1 -d "$(pod_ci "$1" "$2")" -c "$3" < /dev/null
}
pod_sql() {
  local t=$1 db=$2; shift 2
  kc exec -i "$POD" -c pg -- env PGPASSFILE=/work/pgpass PGAPPNAME=pg-managed-copy \
    psql -X -q -v ON_ERROR_STOP=1 -d "$(pod_ci "$t" "$db")" "$@"
}

# Runs pod/run.sh detached (it survives a lost connection; a re-run finds it again) and follows its log. A copy this
# run already finished is not repeated unless FORCE_COPY=1. Results land in RUN_DIR/<label>/. Args: <label> VAR=value...
pod_status() { kc exec "$POD" -c pg -- sh -c 'cd /work; if [ -s done ]; then echo "done $(cat done)"; elif [ -s run.pid ] && kill -0 "$(cat run.pid)" 2>/dev/null; then echo running; else echo idle; fi'; }
pod_copy() {
  local label=$1 st n=0 out i
  shift
  st=$(again pod_status)
  case $st in
    'done 0') if [ "${FORCE_COPY:-0}" != 1 ]; then echo "   the copy already finished in this pod (FORCE_COPY=1 repeats it)"; st=finished; fi ;;
  esac
  case $st in
    finished) ;;
    running) echo "   the copy is still running: following it" ;;
    *)
      if ! kc exec "$POD" -c pg -- env "$@" LOGIN_CHECK="$(cat "$RUN_DIR/login-check.txt" 2>/dev/null || true)" sh -c \
        "cd /work && rm -f $(echo $RESULTS | tr ' ' '\n' | grep -vx source.name | tr '\n' ' ')"' && { nohup bash run.sh > run.log 2>&1 & echo $! > run.pid; } && echo started' >/dev/null; then
        # The answer may be what was lost: the pod's state decides, never a second start.
        case $(again pod_status) in running|'done '*) ;; *) die "the copy did not start in $POD" ;; esac
      fi
      echo "   started in $POD (up to $COPY_TIMEOUT_MIN min)" ;;
  esac
  for i in $(seq 1 $((COPY_TIMEOUT_MIN * 6))); do
    out=$(kc exec "$POD" -c pg -- sh -c "sed -n '$((n + 1)),\$p' /work/run.log 2>/dev/null; true" 2>/dev/null || true)
    if [ -n "$out" ]; then printf '%s\n' "$out" | sed 's/^/   /'; n=$((n + $(printf '%s\n' "$out" | wc -l))); fi
    st=$(kc exec "$POD" -c pg -- sh -c 'cat /work/done 2>/dev/null; true' 2>/dev/null || true)
    [ -z "$st" ] || break
    sleep 10
  done
  pod_results "$label"
  [ -n "$st" ] || die "the copy did not finish in $COPY_TIMEOUT_MIN min ($POD kept; re-run the step to follow it again)"
  [ "$st" = 0 ] || die "the copy stopped at its $st stage (log: $RUN_DIR/$label/run.log)"
}
pod_results_get() { kc exec "$POD" -c pg -- sh -c "cd /work && ls $(echo $RESULTS) 2>/dev/null | tar -cf - -T -" | tar -C "$RUN_DIR/$1" -xf -; }
pod_results() { # <label>
  mkdir -p "$RUN_DIR/$1"
  again pod_results_get "$1"
  chmod 600 "$RUN_DIR/$1"/* 2>/dev/null || true
}
# Copy SRC -> DST, then compare.py on the results. Args: <label> <pod|managed> <db> <pod|managed> <db> <mode> <mark> [VAR=value...]
copy_and_compare() {
  local label=$1 src=$2 sdb=$3 dst=$4 ddb=$5 mode=$6 mark=$7 scab dcab
  shift 7
  [ "$src" = pod ] && scab=$POD_CA || scab=$MANAGED_CA
  [ "$dst" = pod ] && dcab=$POD_CA || dcab=$MANAGED_CA
  if dry "would copy $sdb on $src ($mode) into $dst as $ddb, marked '$mark', then compare"; then return 0; fi
  pod_copy "$label" MODE="$mode" SRC_HOST="$(flagship_db_host "$src")" SRC_DB="$sdb" SRC_CA="$scab" \
    DST_HOST="$(flagship_db_host "$dst")" DST_DB="$ddb" DST_CA="$dcab" ADMIN="$ADMIN" MARK="$mark" \
    STAMP="$RUN_ID" JOBS="${JOBS:-4}" "$@"
  python3 -I "$HERE/compare.py" "$RUN_DIR/$label" $([ "$dst" = managed ] && echo --managed) \
    ${COMPARE_ALLOW:+--allow "$COMPARE_ALLOW"} | tee "$RUN_DIR/$label/compare.txt"
}

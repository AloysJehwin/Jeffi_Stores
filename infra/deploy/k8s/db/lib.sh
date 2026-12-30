# Shared helpers for the production DB release scripts (sourced, never run directly).
# RDS is reached through an SSH tunnel via the k3s core node (it sits in the VPC, next to RDS), as app_user
# with IAM tokens: app_user owns the app tables. rehearse.sh sets REHEARSAL=true and PG* at a local copy.
# JEFFI_CLOUD=azure (or --cloud=azure): the Azure core and the flagship Postgres FLAGSHIP_DB names (target.sh): the pod
# on the core through a kubectl port-forward over the k8s API (Tailscale), or the managed flexible server straight over
# the tailnet (the core routes its subnet), with passwords from Key Vault (infra/deploy/azure/README.md, infra/deploy/azure/postgres).
set -euo pipefail
REPO=$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)
CLOUD=${JEFFI_CLOUD:-aws}
for a in "$@"; do case $a in --cloud=*) CLOUD=${a#--cloud=} ;; esac; done
case $CLOUD in aws|azure) export JEFFI_CLOUD=$CLOUD ;; *) echo "unknown cloud: $CLOUD" >&2; exit 2 ;; esac
# Which cluster is the flagship: aws until the cutover, azure after it (CI passes the repository variable
# FLAGSHIP_CLOUD; infra/deploy/azure/cutover/README.md). Until then Azure renders on standby (overlays/azure-standby); after
# it nothing re-applies or migrates the AWS platform, whose RDS is the pre-cutover copy. Unset: AWS as always, and
# no Azure render (say which).
FLAGSHIP_CLOUD=${FLAGSHIP_CLOUD:-}
case $FLAGSHIP_CLOUD in ''|aws|azure) ;; *) echo "unknown FLAGSHIP_CLOUD: $FLAGSHIP_CLOUD (aws or azure)" >&2; exit 2 ;; esac
refuse_if_aws_retired() {
  [ "$CLOUD" = aws ] && [ "$FLAGSHIP_CLOUD" = azure ] || return 0
  echo "$(basename "$0"): FLAGSHIP_CLOUD=azure, so the AWS platform is retired (its cluster frozen, its RDS the pre-cutover copy). Run it with JEFFI_CLOUD=azure." >&2
  exit 2
}
AZ_RG=${AZ_RG:-jeffi-prod-cin}
AZ_KEY_VAULT=${AZ_KEY_VAULT:-jeffi-prod-kv}
source "$REPO/infra/deploy/k8s/db/target.sh"
source "$REPO/infra/deploy/k8s/db/retry-locks.sh"
AZ_PG_HOST=${AZ_PG_HOST:-} # the host the apps use (kv-sync.sh): az_db sets it from the target
AZ_PG_PORT=${AZ_PG_PORT:-15433} # pod: local end of the port-forward, apart from the RDS tunnel's PORT, which restores hold at the same time
# pod: plain TCP through the port-forward: it is already inside the API server's TLS tunnel and lands on the pod's
# loopback (postgres.yaml allows only that without TLS). A TLS close can end in a reset, and kubectl drops the forward on one.
AZ_PG_SSLMODE=${AZ_PG_SSLMODE:-disable}
# managed: TLS checked against Azure's roots and the server's name; the overlay's file, the same one the pods get.
AZ_PG_ROOTS=$REPO/infra/deploy/k8s/overlays/azure/azure-db-roots.crt
# managed: what these sessions call themselves, which the controller's login watch expects (lib/infrastructure/db-logins.ts).
AZ_PG_APP=jeffi-release
AZ_PG_HOSTADDR=${AZ_PG_HOSTADDR:-} # managed: the private address, when this machine can't resolve the name
AZ_PG_ZONE=${AZ_PG_ZONE:-jeffi-prod.private.postgres.database.azure.com}
AZ_PG_NAMESPACE=${AZ_PG_NAMESPACE:-jeffi}
AZ_PG_SERVICE=${AZ_PG_SERVICE:-flagship-postgres}
AZ_PG_ADMIN=${AZ_PG_ADMIN:-jeffiadmin}
# The database's master login (owner of the oldest tables): RDS's postgres; on Azure the pod's superuser, or the managed
# server's admin (azure_pg_admin, no superuser): both jeffiadmin.
MASTER_ROLE=postgres; [ "$CLOUD" = azure ] && MASTER_ROLE=$AZ_PG_ADMIN
RDS_HOST=${RDS_HOST:-jeffi-stores-db.cjmaa6acimgm.us-east-1.rds.amazonaws.com}
RDS_INSTANCE=${RDS_INSTANCE:-jeffi-stores-db}
CORE=${CORE_HOST:-ec2-user@32.196.38.130}
SSH_KEY=${SSH_KEY:-$HOME/.ssh/jeffi-stores-key.pem}
PORT=${TUNNEL_PORT:-15432}
REHEARSAL=${REHEARSAL:-false}
CTRL=jeffi-stores-controller-service
export AWS_REGION=${AWS_REGION:-us-east-1}
if [ "$CLOUD" = azure ]; then export KUBECONFIG=${KUBECONFIG:-$HOME/.kube/jeffi-azure.yaml}
else export KUBECONFIG=${KUBECONFIG:-$HOME/.kube/jeffi-k3s.yaml}; fi
export PGGSSENCMODE=disable  # no Kerberos attempt (a corporate krb5 realm only adds noise to auth errors)
STAMP=${STAMP:-$(date +%Y%m%d-%H%M)}
OUT_DIR=${OUT_DIR:-$HOME/Documents/db-backups/release-$STAMP}

DRY_RUN=false; YES=false
for a in "$@"; do case $a in --dry-run) DRY_RUN=true ;; --yes) YES=true ;; esac; done

say() { printf '\n== %s\n' "$*"; }
# Images are tagged by the last commit that changed what goes into them, so script/doc-only commits reuse them.
# Fixed at 8 characters: %h's length depends on the clone, and a Mac and CI must agree on the tag.
image_sha() {
  git -C "$REPO" log -1 --format=%H -- . ':(exclude)infra/docs' ':(exclude)infra/deploy/k8s' ':(exclude,glob)**/tests/**' \
    ':(exclude,glob)**/integration-tests/**' ':(exclude)graphify-out' ':(exclude).github' ':(exclude,glob)*.md' | cut -c1-8
}
image_tag() { echo "local-$(image_sha)"; }
confirm() {
  $YES && return 0
  read -r -p "$1 Type yes to continue: " a
  [ "$a" = yes ] || { echo "Stopped."; exit 1; }
}

# EXIT cleanup that scripts add to instead of setting their own trap (a later `trap … EXIT` would replace this one).
EXIT_HOOKS=()
on_exit() { EXIT_HOOKS+=("$1"); }
run_exit_hooks() { local h; for h in ${EXIT_HOOKS[@]+"${EXIT_HOOKS[@]}"}; do eval "$h" || true; done; }
trap run_exit_hooks EXIT

listening() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
CORE_IP=${CORE#*@}
# The core's security group allows SSH from listed IPs only; a home IP changes now and then.
ssh_allowed() {
  local ip sg cidrs
  ip=$(curl -s --max-time 10 https://checkip.amazonaws.com)
  sg=$(aws ec2 describe-instances --filters "Name=ip-address,Values=$CORE_IP" \
    --query 'Reservations[0].Instances[0].SecurityGroups[0].GroupId' --output text)
  cidrs=$(aws ec2 describe-security-groups --group-ids "$sg" \
    --query 'SecurityGroups[0].IpPermissions[?FromPort==`22`].IpRanges[].CidrIp' --output text | tr '\t' ' ')
  python3 -I -c 'import ipaddress, sys; ip = ipaddress.ip_address(sys.argv[1])
sys.exit(0 if any(ip in ipaddress.ip_network(c) for c in sys.argv[2:]) else 1)' "$ip" $cidrs && return 0
  echo "SSH to the core is allowed only from $cidrs, and your IP is $ip. Allow it, then re-run:" >&2
  echo "  aws ec2 authorize-security-group-ingress --group-id $sg --protocol tcp --port 22 --cidr $ip/32" >&2
  return 1
}

# SSH forward to the core; when port 22 is unreachable (a VPN's rotating exit IPs, a CI runner), the same
# forward over SSM Session Manager, which needs no inbound rule. TUNNEL=ssm skips the SSH attempt.
ssh_forward() { # <local port> <target>; replaces one of ours that holds the port but stopped forwarding (network change, sleep)
  pkill -f "ssh .*-L $1:" 2>/dev/null || true
  pkill -f "localPortNumber[^0-9]{0,6}$1([^0-9]|$)" 2>/dev/null || true; sleep 1
  [ "${TUNNEL:-auto}" = ssm ] ||
    { ssh -i "$SSH_KEY" -f -N -o ConnectTimeout=8 -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 -L "$1:$2" "$CORE" && return 0; }
  # A session the agent refused is usually fine a little later (it refuses while many are opening or open).
  local n; for n in 1 2 3 4 5; do ssm_forward "$1" "$2" && return 0; [ $n = 5 ] || sleep $((n * 5)); done
  [ "${TUNNEL:-auto}" = ssm ] || ssh_allowed || true
  return 1
}
# Close a session this script opened. A session left open stays on the core for 20 minutes, and enough of them
# make the agent refuse new ones ("Plugin with name Port not found"), so a failure to close one is said aloud.
# When the API call is refused, the plugin is asked to end the session itself: on SIGINT it sends the session's
# terminate flag over its own data channel, which needs no IAM permission.
close_session() {
  local err how="it stays open on the core for 20 minutes"
  err=$(aws ssm terminate-session --session-id "$1" 2>&1 >/dev/null) && return 0
  if pkill -INT -f "session-manager-plugin.*$1" 2>/dev/null; then sleep 2; how="its plugin was asked to end it instead"; fi
  echo "${GITHUB_ACTIONS:+::warning::}ssm:TerminateSession failed for $1 ($how; re-run github-oidc.sh if the deploy role lacks it): $(tr '\n' ' ' <<<"$err")" >&2
}
ssm_forward() {
  command -v session-manager-plugin >/dev/null ||
    { echo "SSH failed. To tunnel over SSM instead (no port 22) install the Session Manager plugin: brew install --cask session-manager-plugin, or on Linux the .deb from https://s3.amazonaws.com/session-manager-downloads/plugin/latest/ubuntu_64bit/session-manager-plugin.deb" >&2; return 1; }
  local id
  id=$(aws ec2 describe-addresses --public-ips "$CORE_IP" --query 'Addresses[0].InstanceId' --output text)
  echo "Forwarding :$1 over SSM ($id)" >&2
  # The remote-host document refuses 127.0.0.1; a port on the core itself has its own document.
  local doc=AWS-StartPortForwardingSessionToRemoteHost params="host=${2%:*},portNumber=${2##*:},localPortNumber=$1"
  [ "${2%:*}" = 127.0.0.1 ] && { doc=AWS-StartPortForwardingSession; params="portNumber=${2##*:},localPortNumber=$1"; }
  pkill -f "localPortNumber[^0-9]{0,6}$1([^0-9]|$)" 2>/dev/null || true
  local log pid sid=
  log=$(mktemp "${TMPDIR:-/tmp}/ssm-forward-$1.XXXXXX")
  nohup aws ssm start-session --target "$id" --document-name "$doc" --parameters "$params" >"$log" 2>&1 &
  pid=$!
  for _ in $(seq 1 60); do
    if listening "$1"; then
      sid=$(grep -o 'SessionId: [^ ]*' "$log" | head -1 | cut -d' ' -f2)
      # A CI runner is torn down without closing its sessions; left open on the core they pile up until
      # the agent stops opening new ones, so close ours when the job's script exits.
      [ -n "${GITHUB_ACTIONS:-}" ] && [ -n "$sid" ] && on_exit "close_session $sid"
      return 0
    fi
    kill -0 "$pid" 2>/dev/null || break # the session ended without opening the port: no point waiting out the minute
    sleep 1
  done
  echo "SSM forward on :$1 didn't open:" >&2
  sed 's/^/  /' "$log" >&2
  sid=$(grep -o 'SessionId: [^ ]*' "$log" | head -1 | cut -d' ' -f2)
  [ -n "$sid" ] && aws ssm terminate-session --session-id "$sid" >/dev/null 2>&1 || true
  return 1
}
pg_up() { pg_isready -h 127.0.0.1 -p "$PORT" -t 10 -q 2>/dev/null; }

# Azure: a Key Vault value, for command substitution only (never echo it).
kv_secret() { az keyvault secret show --vault-name "$AZ_KEY_VAULT" --name "$1" --query value -o tsv; }
# app_user's and the admin's passwords in a 0600 PGPASSFILE (libpq, psql and migra read it), removed on exit:
# no password in argv or the environment. Children of this script reuse it. app_user's is the same on both targets
# (the move copies the role with its password); the admin's is pg-admin-password on the pod and
# pg-managed-admin-password on the managed server, whose line names its host, so one file serves both.
az_pgpass() {
  [ -n "${PGPASSFILE:-}" ] && [ -s "$PGPASSFILE" ] && return 0
  local d app admin madmin
  d=$(mktemp -d); chmod 700 "$d"; on_exit "rm -rf '$d'"
  esc() { sed 's/[\\:]/\\&/g'; }
  app=$(kv_secret pg-app-password 2>/dev/null | esc || true)
  admin=$(kv_secret pg-admin-password 2>/dev/null | esc || true)
  madmin=$(kv_secret pg-managed-admin-password 2>/dev/null | esc || true)
  if [ "${FLAGSHIP_DB:-pod}" = managed ]; then
    [ -n "$madmin" ] || { echo "pg-managed-admin-password is not readable in $AZ_KEY_VAULT" >&2; exit 1; }
  else
    [ -n "$admin" ] || { echo "pg-admin-password is not readable in $AZ_KEY_VAULT" >&2; exit 1; }
  fi
  (umask 077; {
    [ -z "$madmin" ] || printf '%s:5432:*:%s:%s\n' "$AZ_PG_MANAGED_HOST" "$AZ_PG_ADMIN" "$madmin"
    [ -z "$app" ] || printf '*:*:*:app_user:%s\n' "$app"
    [ -z "$admin" ] || printf '*:*:*:%s:%s\n' "$AZ_PG_ADMIN" "$admin"
  } > "$d/pgpass")
  export PGPASSFILE=$d/pgpass
}
# FLAGSHIP_DB resolved once (target.sh) and exported, so child scripts skip the vault.
db_target() { local v; v=$(flagship_db_target) || exit 1; export FLAGSHIP_DB=$v; }
# The flagship Postgres for these scripts, by FLAGSHIP_DB. pod: a kubectl port-forward to its Service (reuses one
# already answering on AZ_PG_PORT); the scripts connect to 127.0.0.1:$AZ_PG_PORT, which needs only the k8s API
# (KUBECONFIG). managed: az_db_managed.
az_db() {
  db_target
  if [ "$FLAGSHIP_DB" = managed ]; then az_db_managed; return 0; fi
  [ -n "$AZ_PG_HOST" ] || AZ_PG_HOST=$AZ_PG_POD_HOST
  export AZ_PG_HOST PG_ADDR=127.0.0.1
  az_pgpass
  if ! { listening "$AZ_PG_PORT" && pg_isready -h 127.0.0.1 -p "$AZ_PG_PORT" -t 5 -q 2>/dev/null; }; then
    local log pf
    log=$(mktemp "${TMPDIR:-/tmp}/pg-forward.XXXXXX"); on_exit "rm -f '$log'"
    kubectl -n "$AZ_PG_NAMESPACE" port-forward "svc/$AZ_PG_SERVICE" "$AZ_PG_PORT:5432" >"$log" 2>&1 &
    pf=$!; on_exit "kill $pf 2>/dev/null"
    for _ in $(seq 1 15); do
      pg_isready -h 127.0.0.1 -p "$AZ_PG_PORT" -t 5 -q 2>/dev/null && return 0
      kill -0 "$pf" 2>/dev/null || break
      sleep 2
    done
    echo "$AZ_PG_SERVICE does not answer through kubectl port-forward on :$AZ_PG_PORT (KUBECONFIG=$KUBECONFIG; is the pod Ready: kubectl -n $AZ_PG_NAMESPACE get pod flagship-postgres-0?):" >&2
    sed 's/^/  /' "$log" >&2
    exit 1
  fi
}
# The managed server by name over the tailnet (the core advertises 10.60.2.0/24), TLS verify-full against Azure's
# roots. Its private name resolves only through Azure DNS (in the cluster, or a tailnet split DNS to it); elsewhere
# libpq gets the zone's A record as hostaddr and still checks the certificate against the name.
az_db_managed() {
  [ -n "$AZ_PG_HOST" ] || AZ_PG_HOST=$AZ_PG_MANAGED_HOST
  AZ_PG_PORT=5432 AZ_PG_SSLMODE=verify-full
  export AZ_PG_HOST PG_ADDR=$AZ_PG_HOST AZ_PG_PORT AZ_PG_SSLMODE
  az_pgpass
  if [ -z "$AZ_PG_HOSTADDR" ] && ! python3 -I -c 'import socket, sys; socket.gethostbyname(sys.argv[1])' "$AZ_PG_HOST" 2>/dev/null; then
    AZ_PG_HOSTADDR=$(az_pg_addr)
    [ -n "$AZ_PG_HOSTADDR" ] || { echo "No A record for $AZ_PG_HOST in $AZ_PG_ZONE: is the server there (infra/deploy/azure/postgres/apply.sh)?" >&2; exit 1; }
  fi
  export AZ_PG_HOSTADDR
  for _ in $(seq 1 15); do
    pg_isready -d "$(az_conninfo) dbname=postgres" -t 10 -q 2>/dev/null && return 0
    sleep 2
  done
  echo "$AZ_PG_HOST (${AZ_PG_HOSTADDR:-by name}) does not answer on 5432 with a certificate valid for that name: is this machine on the tailnet with routes accepted (tailscale up --accept-routes), and may it reach 10.60.2.0/24:5432 (infra/deploy/azure/postgres/README.md)? Try: psql \"$(az_conninfo) dbname=postgres user=$AZ_PG_ADMIN\"" >&2
  exit 1
}
# The managed server's private address from its DNS zone (the GitHub deploy identity has Reader on the group). Its
# public name is a CNAME to the zone's record, whose name needn't be the server's; without dig, the server's name or
# the zone's only record.
az_pg_addr() {
  local cname=''
  command -v dig >/dev/null 2>&1 && cname=$(dig +short CNAME "$AZ_PG_HOST" 2>/dev/null | head -1 || true)
  az network private-dns record-set a list -g "$AZ_RG" -z "$AZ_PG_ZONE" -o json | python3 -I -c 'import json, sys
recs = [r for r in json.load(sys.stdin) if r.get("aRecords")]
name, cname = sys.argv[1], sys.argv[2].rstrip(".").lower()
mine = [r for r in recs if cname and r.get("fqdn", "").rstrip(".").lower() == cname] \
  or [r for r in recs if r.get("name") == name] or (recs if len(recs) == 1 else [])
print(mine[0]["aRecords"][0]["ipv4Address"] if mine else "")' "${AZ_PG_HOST%%.*}" "$cname"
}
# libpq options for the Azure flagship (after tunnel); callers add dbname= and user=.
az_conninfo() {
  printf "host=%s port=%s sslmode=%s" "${PG_ADDR:?tunnel first}" "$AZ_PG_PORT" "$AZ_PG_SSLMODE"
  [ "${FLAGSHIP_DB:-pod}" != managed ] || printf " sslrootcert='%s' application_name=%s" "$AZ_PG_ROOTS" "$AZ_PG_APP"
  [ -z "$AZ_PG_HOSTADDR" ] || printf ' hostaddr=%s' "$AZ_PG_HOSTADDR"
}
# The same as a URL for <user> <db> (schema-diff.sh, run-migrations.sh); the password comes from PGPASSFILE.
az_url() {
  local q="sslmode=$AZ_PG_SSLMODE"
  [ "${FLAGSHIP_DB:-pod}" != managed ] || q="$q&sslrootcert=$AZ_PG_ROOTS&application_name=$AZ_PG_APP"
  [ -z "$AZ_PG_HOSTADDR" ] || q="$q&hostaddr=$AZ_PG_HOSTADDR"
  echo "postgresql://$1@${PG_ADDR:?tunnel first}:$AZ_PG_PORT/$2?$q"
}
# managed: the certificate file, the session's name and, where the name doesn't resolve here, the address, in the
# callers' subshells only (exported for the whole script, PGHOSTADDR would also steer schema-diff.sh's scratch database).
az_pg_env() {
  [ "${FLAGSHIP_DB:-pod}" = managed ] || return 0
  export PGSSLROOTCERT=$AZ_PG_ROOTS PGAPPNAME=$AZ_PG_APP
  [ -z "$AZ_PG_HOSTADDR" ] || export PGHOSTADDR=$AZ_PG_HOSTADDR
}

tunnel() {
  $REHEARSAL && return 0
  if [ "$CLOUD" = azure ]; then az_db; return 0; fi
  if listening "$PORT"; then for _ in 1 2 3; do pg_up && return 0; sleep 2; done; fi
  ssh_forward "$PORT" "$RDS_HOST:5432"
  for _ in $(seq 1 15); do pg_up && return 0; sleep 1; done
  echo "Could not open the tunnel to $RDS_HOST through $CORE" >&2; exit 1
}

# libpq env for app_user (a fresh IAM token per call; they expire after 15 minutes) and for the master user postgres.
pg_env() {
  if $REHEARSAL; then export PGUSER=app_user PGPASSWORD=$REHEARSAL_PW; return 0; fi
  if [ "$CLOUD" = azure ]; then export PGHOST=${PG_ADDR:?tunnel first} PGPORT=$AZ_PG_PORT PGUSER=app_user PGSSLMODE=$AZ_PG_SSLMODE; az_pg_env; return 0; fi
  export PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=app_user PGSSLMODE=require
  PGPASSWORD=$(aws rds generate-db-auth-token --hostname "$RDS_HOST" --port 5432 --username app_user)
  export PGPASSWORD
}
pg_master_env() {
  if $REHEARSAL; then export PGUSER=postgres PGPASSWORD=$REHEARSAL_PW; return 0; fi
  if [ "$CLOUD" = azure ]; then export PGHOST=${PG_ADDR:?tunnel first} PGPORT=$AZ_PG_PORT PGUSER=$AZ_PG_ADMIN PGSSLMODE=$AZ_PG_SSLMODE; az_pg_env; return 0; fi
  export PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres PGSSLMODE=require
  PGPASSWORD=$(aws secretsmanager get-secret-value --secret-id jeffi/production --query SecretString --output text |
    python3 -I -c 'import json, sys; print(json.load(sys.stdin)["RDS_MASTER_PASSWORD"])')
  export PGPASSWORD
}
psql_app() { local db=$1; shift; (pg_env; psql -d "$db" -v ON_ERROR_STOP=1 "$@"); }
psql_master() { local db=$1; shift; (pg_master_env; psql -d "$db" -v ON_ERROR_STOP=1 "$@"); }
# role_password ROLE FILE: ROLE's password from a 0600 FILE, sent as a SCRAM-SHA-256 verifier made here, so the
# password itself reaches neither argv, the environment nor the server. The ALTER ROLE runs inside a DO block, which
# log_statement = ddl does not log; as superuser (the pod) statement and error logging are off for the session too.
role_password() {
  local v
  v=$(scram_verifier "$2") || return 1
  {
    echo "SELECT rolsuper AS su FROM pg_roles WHERE rolname = current_user \\gset"
    echo "\\if :su"
    echo "SET log_statement = 'none';"
    echo "SET log_min_error_statement = 'panic';"
    echo "\\endif"
    printf "SELECT format('DO \$pgm\$ BEGIN EXECUTE %%L; END \$pgm\$', format('ALTER ROLE %%I PASSWORD %%L', '%s', '%s')) \\\\gexec\n" "$1" "$v"
  } | psql_master postgres -q
}
# A SCRAM-SHA-256 verifier for the password in FILE, as PostgreSQL stores one (4096 iterations, 16-byte salt); a trailing
# newline is dropped, as psql's backticks did. Printable ASCII only, which SASLprep leaves as it is.
scram_verifier() {
  python3 -I -c 'import base64, hashlib, hmac, os, sys
pw = open(sys.argv[1], "rb").read()
pw = pw[:-1] if pw.endswith(b"\n") else pw
if not pw or any(c < 0x21 or c > 0x7e for c in pw): sys.exit("the password must be printable ASCII without spaces")
salt, n = os.urandom(16), 4096
key = hashlib.pbkdf2_hmac("sha256", pw, salt, n)
ck, sk = (hmac.new(key, m, hashlib.sha256).digest() for m in (b"Client Key", b"Server Key"))
b64 = lambda x: base64.b64encode(x).decode()
print("SCRAM-SHA-256$%d:%s$%s:%s" % (n, b64(salt), b64(hashlib.sha256(ck).digest()), b64(sk)))' "$1"
}
pg_major() { psql_app jeffi_stores -Atc "show server_version_num" | cut -c1-2; }
# pg_dump/pg_restore matching the server's major version (the local client may be older).
pg_docker() {
  local image="postgres:$(pg_major)-alpine"
  mkdir -p "$OUT_DIR"
  (pg_env; docker run --rm -i -e PGHOST=host.docker.internal -e PGPORT -e PGUSER -e PGPASSWORD -e PGSSLMODE \
    -v "$OUT_DIR:/out" "$image" "$@")
}

# schema-diff.sh against <db> (the IAM token stays signed for the real endpoint, the connection uses the tunnel).
schema_diff() {
  local db=$1; shift
  if $REHEARSAL; then
    local temp='' # upgrade-check.sh: the desired schema goes into an empty database of the same server, not a container
    if [ -n "${REHEARSAL_TEMP_DB:-}" ]; then
      temp="postgresql://postgres:$REHEARSAL_PW@127.0.0.1:$PGPORT/$REHEARSAL_TEMP_DB"
      psql "${temp%/*}/postgres" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $REHEARSAL_TEMP_DB" -c "CREATE DATABASE $REHEARSAL_TEMP_DB" 2>/dev/null
    fi
    RDS_DB=$db TARGET_URL="postgresql://app_user:$REHEARSAL_PW@127.0.0.1:$PGPORT/$db" SCHEMA_DIFF_OUT=$OUT_DIR SCHEMA_TEMP_URL=$temp \
      bash "$REPO/infra/deploy/schema-diff.sh" "$@"
  elif [ "$CLOUD" = azure ]; then # the password comes from PGPASSFILE
    RDS_DB=$db TARGET_URL="$(az_url app_user "$db")" SCHEMA_DIFF_OUT=$OUT_DIR \
      bash "$REPO/infra/deploy/schema-diff.sh" "$@"
  else
    RDS_HOST=$RDS_HOST RDS_PORT=5432 RDS_CONNECT_HOST=127.0.0.1 RDS_CONNECT_PORT=$PORT RDS_USER=app_user RDS_DB=$db \
      SCHEMA_DIFF_OUT=$OUT_DIR bash "$REPO/infra/deploy/schema-diff.sh" "$@"
  fi
}

# The platform manifests with every jeffi-stores-* image at <tag> (rollout.sh, and 40-tenant-fanout.sh's Job).
# On Azure, the overlay (cluster identity for AWS and Key Vault, the AWS tenant edge); it refuses to render while a
# placeholder is left in it (infra/deploy/k8s/overlays/azure/kustomization.yaml). Before the cutover (FLAGSHIP_CLOUD=aws),
# azure-standby: the cron runner, messaging, documents and voice at 0.
platform_manifests() {
  local dir=$REPO/infra/deploy/k8s/platform out
  if [ "$CLOUD" = azure ]; then
    case $FLAGSHIP_CLOUD in
      azure) dir=$REPO/infra/deploy/k8s/overlays/azure ;;
      aws) dir=$REPO/infra/deploy/k8s/overlays/azure-standby ;;
      *) echo "Set FLAGSHIP_CLOUD to render the Azure platform: aws before the cutover (standby: the cron runner, messaging, documents and voice at 0), azure after it" >&2; return 1 ;;
    esac
  fi
  out=$(kubectl kustomize "$dir")
  if grep -q 'REPLACE_ME' <<<"$out"; then echo "$dir still has REPLACE_ME placeholders" >&2; return 1; fi
  sed -E "s#(708835965056\.dkr\.ecr\.us-east-1\.amazonaws\.com/jeffi-stores-[a-z-]+):[A-Za-z0-9._-]+#\1:$1#g" <<<"$out"
}

k8s_up() { kubectl get nodes --request-timeout=10s >/dev/null 2>&1; }
k8s_tunnel() {
  if [ "$CLOUD" = azure ]; then # the kubeconfig's server is the core's Tailscale address (the Postgres port-forward rides on it)
    for _ in 1 2 3; do k8s_up && return 0; sleep 3; done
    echo "The Azure cluster does not answer over Tailscale (KUBECONFIG=$KUBECONFIG)" >&2; exit 1
  fi
  if listening 16443; then for _ in 1 2 3; do k8s_up && return 0; sleep 2; done; fi
  ssh_forward 16443 127.0.0.1:6443 || { echo "Could not open a tunnel to the cluster through $CORE" >&2; exit 1; }
  for _ in $(seq 1 10); do k8s_up && return 0; sleep 2; done
  echo "Tunnel is up but the cluster does not answer (KUBECONFIG=$KUBECONFIG)" >&2; exit 1
}
# POST an internal route from inside the controller pod; CRON_SECRET goes over stdin, never into argv.
in_cluster() {
  local job=$1 path=$2 body=${3:-}
  kubectl -n jeffi get secret cron-secret -o jsonpath='{.data.CRON_SECRET}' | base64 -d |
    kubectl -n jeffi exec -i deploy/$CTRL -- env CRON_BODY="$body" CRON_VERBOSE=1 CRON_TIMEOUT_MS=900000 \
      sh -c "read -r CRON_SECRET; export CRON_SECRET; exec node infra/deploy/k8s-cron.mjs $job POST $path"
}

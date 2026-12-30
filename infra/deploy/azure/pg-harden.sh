#!/bin/bash
# Bring the running flagship Postgres up to infra/deploy/k8s/overlays/azure/postgres.yaml without a restart (the
# StatefulSet is OnDelete): 1. the databases' CA and the flagship's certificate (db-tls.yaml); 2. tls-init's own
# script, read from the manifest, run in the pod: the certificate and pg_hba.conf (scram, the socket too) onto the
# data disk; 3. connection and DDL logging (ALTER SYSTEM); 4. a reload and checks (no hba errors, the certificate
# verifies against the CA, the socket wants a password). Idempotent; dry run without --apply.
# Clients can verify only after this: then switch DB_SSL to verify with DB_SSL_CA (flagship-postgres-tls's ca.crt) in
# patches/*-identity.yaml, TENANT_PLATFORM_DB_SSL in patches/provisioning.yaml, and the backup to verify-full.
# Usage: JEFFI_CLOUD=azure bash infra/deploy/azure/pg-harden.sh [--apply]
export JEFFI_CLOUD=azure
APPLY=false; for a in "$@"; do [ "$a" = --apply ] && APPLY=true; done
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/../k8s/db/lib.sh"
db_target
[ "$FLAGSHIP_DB" = pod ] || { echo "pg-harden.sh is for the pod; the managed server's TLS and logging are server parameters (infra/deploy/azure/postgres/server.bicep)" >&2; exit 2; }
NS=$AZ_PG_NAMESPACE POD=flagship-postgres-0 OVERLAY=$HERE/../k8s/overlays/azure
k() { kubectl -n "$NS" "$@"; }

say "Certificate flagship-postgres-tls"
ready=$(k get certificate flagship-postgres-tls -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}' 2>/dev/null || true)
echo "ready: ${ready:-not created}"
if $APPLY && [ "$ready" != True ]; then
  kubectl apply -f "$OVERLAY/db-tls.yaml"
  k wait --for=condition=Ready certificate/flagship-postgres-tls --timeout=300s
fi

tunnel
say "Now on $POD"
psql_master postgres -At -F ' ' -c "select line_number, type, auth_method from pg_hba_file_rules order by line_number"
psql_master postgres -At -F ' = ' -c "select name, setting from pg_settings where name in ('log_connections', 'log_disconnections', 'log_statement') order by name"
psql_master postgres -At -c "select 'socket sessions now: ' || count(*) from pg_stat_activity where backend_type = 'client backend' and client_port = -1"
if ! $APPLY; then echo "Dry run: nothing changed (--apply)."; exit 0; fi

say "Certificate and pg_hba.conf onto the data disk"
# kubectl prints a multi-document file as one List or as separate objects, by version: take either.
script=$(k create --dry-run=client -f "$OVERLAY/postgres.yaml" -o json |
  jq -rs '[.[] | if .kind == "List" then .items[] else . end | select(.kind == "StatefulSet")][0].spec.template.spec.initContainers[0].command[2] // empty')
[ -n "$script" ] || { echo "Could not read tls-init's script from $OVERLAY/postgres.yaml" >&2; exit 1; }
stage=/var/lib/postgresql/data/.tls-stage
k exec "$POD" -c postgres -- sh -c "rm -rf $stage; mkdir -m 700 $stage"
on_exit "kubectl -n $NS exec $POD -c postgres -- rm -rf $stage >/dev/null 2>&1"
for f in tls.crt tls.key ca.crt; do
  k get secret flagship-postgres-tls -o "jsonpath={.data.${f//./\\.}}" | base64 -d |
    k exec -i "$POD" -c postgres -- sh -c "umask 077; cat > $stage/$f"
done
printf '%s\n' "$script" | k exec -i "$POD" -c postgres -- env PG_TLS_DIR="$stage" sh -s

say "Logging, reload"
psql_master postgres -q <<'SQL'
ALTER SYSTEM SET log_connections = on;
ALTER SYSTEM SET log_disconnections = on;
ALTER SYSTEM SET log_statement = 'ddl';
SELECT pg_reload_conf();
SQL
sleep 2

say "Checks"
bad=$(psql_master postgres -Atc "select count(*) from pg_hba_file_rules where error is not null")
[ "$bad" = 0 ] || { echo "pg_hba.conf has $bad bad lines: select * from pg_hba_file_rules where error is not null" >&2; exit 1; }
psql_master postgres -At -F ' ' -c "select line_number, type, auth_method from pg_hba_file_rules order by line_number"
psql_master postgres -At -F ' = ' -c "select name, setting from pg_settings where name in ('log_connections', 'log_disconnections', 'log_statement') order by name"
# In the pod (TLS through a port-forward can reset it): the served chain and the in-cluster name, against the CA.
k exec "$POD" -c postgres -- sh -c "openssl s_client -starttls postgres -connect 127.0.0.1:5432 -CAfile $stage/ca.crt \
  -verify_hostname $AZ_PG_HOST -verify_return_error </dev/null 2>&1 | grep -E '^Verify return code: 0 '"
out=$(k exec "$POD" -c postgres -- psql -w -U "$AZ_PG_ADMIN" -d postgres -Atc 'select 1' 2>&1 || true)
case $out in
  *'no password supplied'*|*'password authentication failed'*) echo "socket: password required" ;;
  *) echo "The pod's socket did not ask $AZ_PG_ADMIN for a password: $out" >&2; exit 1 ;;
esac

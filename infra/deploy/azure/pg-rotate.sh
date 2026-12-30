#!/bin/bash
# Rotate a flagship database login's password: a new one generated straight into Key Vault (never printed), then set
# on the role as a SCRAM verifier (lib.sh role_password: the password reaches neither argv, the environment nor the
# server). Works on either flagship target (FLAGSHIP_DB, infra/deploy/k8s/db/target.sh); the managed server's admin is
# rotated through its template instead (infra/deploy/azure/postgres/README.md).
#   app_user   the migrator/owner (pg-app-password). Only the release scripts log in with it (az_pgpass reads the
#              vault on every run), so nothing else changes.
#   jeffi_app  the services' login (pg-jeffi-app-password). Then kv-sync.sh --azure-db rewrites the services' URLs,
#              store-secret.sh refreshes jeffi-store, and every platform deployment restarts one at a time; pods not
#              yet restarted keep their open connections but can't open new ones until they are.
# Usage: JEFFI_CLOUD=azure bash infra/deploy/azure/pg-rotate.sh app_user|jeffi_app [--apply]
export JEFFI_CLOUD=azure
ROLE=${1:-}; APPLY=false; for a in "$@"; do [ "$a" = --apply ] && APPLY=true; done
case $ROLE in
  app_user) KV=pg-app-password ;;
  jeffi_app) KV=pg-jeffi-app-password ;;
  *) echo "Usage: JEFFI_CLOUD=azure bash infra/deploy/azure/pg-rotate.sh app_user|jeffi_app [--apply]" >&2; exit 2 ;;
esac
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/../k8s/db/lib.sh"
NS=$AZ_PG_NAMESPACE

tunnel
say "$ROLE on the $FLAGSHIP_DB flagship ($AZ_PG_HOST)"
psql_master postgres -Atc "select 'exists: ' || count(*) from pg_roles where rolname = '$ROLE'"
psql_master postgres -At -F ' ' -c "select 'logged in now from', coalesce(host(client_addr), 'socket'), count(*) from pg_stat_activity where usename = '$ROLE' group by 2 order by 2"
if ! $APPLY; then echo "Dry run: nothing changed (--apply)."; exit 0; fi

umask 077
d=$(mktemp -d); on_exit "rm -rf '$d'"
openssl rand -base64 36 | tr -d '/+=\n' | cut -c1-32 > "$d/pw"
# Vault first: if the ALTER then fails, a re-run generates and sets another pair.
az keyvault secret set --vault-name "$AZ_KEY_VAULT" --name "$KV" --file "$d/pw" --encoding utf-8 --output none
echo "$KV: new version in $AZ_KEY_VAULT"
role_password "$ROLE" "$d/pw" || { echo "ALTER ROLE $ROLE failed: the vault holds a password the role doesn't; re-run this script" >&2; exit 1; }
echo "$ROLE's password set"
if [ "$ROLE" = app_user ]; then
  unset PGPASSFILE; az_pgpass
  psql_app postgres -Atc "select 'login as ' || current_user || ': ok'"
  exit 0
fi

AZ_KEY_VAULT=$AZ_KEY_VAULT AZ_PG_HOST=$AZ_PG_HOST bash "$HERE/kv-sync.sh" --azure-db --apply
JEFFI_CLOUD=azure bash "$HERE/../k8s/bootstrap/store-secret.sh"
for dep in $(kubectl -n "$NS" get deploy -l jeffi.io/tenant=jeffi-stores -o name); do
  kubectl -n "$NS" rollout restart "$dep" && kubectl -n "$NS" rollout status "$dep" --timeout=600s
done
say "Store pods read jeffi-store through their namespace copy: the next reconcile-k8s (release rollout) refreshes them"

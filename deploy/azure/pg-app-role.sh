#!/bin/bash
# One-time move of the services from app_user to jeffi_app on the Azure flagship (founder: CI only reads Key Vault).
# Generates pg-jeffi-app-password into Key Vault unless there (never printed), runs 15-app-roles.sh, checks a jeffi_app
# login (reads products, can't CREATE TABLE), then kv-sync.sh --azure-db --apply. Afterwards restart the services and
# rotate app_user's password (they held it). Idempotent; dry run without --apply.
# Usage: bash deploy/azure/pg-app-role.sh [--apply]
export JEFFI_CLOUD=azure
APPLY=false; for a in "$@"; do [ "$a" = --apply ] && APPLY=true; done
source "$(dirname "$0")/../k8s/db/lib.sh"

pw_set=$(az keyvault secret show --vault-name "$AZ_KEY_VAULT" --name pg-jeffi-app-password --query id -o tsv 2>/dev/null || true)
say "pg-jeffi-app-password in $AZ_KEY_VAULT: $([ -n "$pw_set" ] && echo yes || echo 'no (would be generated)')"
if ! $APPLY; then
  bash "$REPO/deploy/k8s/db/15-app-roles.sh" --dry-run
  AZ_KEY_VAULT=$AZ_KEY_VAULT AZ_PG_HOST=$AZ_PG_HOST bash "$(dirname "$0")/kv-sync.sh" --azure-db
  echo "Dry run: nothing changed (--apply)."; exit 0
fi

umask 077
d=$(mktemp -d); on_exit "rm -rf '$d'"
if [ -z "$pw_set" ]; then
  openssl rand -base64 36 | tr -d '/+=\n' | cut -c1-32 > "$d/pw"
  az keyvault secret set --vault-name "$AZ_KEY_VAULT" --name pg-jeffi-app-password --file "$d/pw" --encoding utf-8 --output none
  echo "pg-jeffi-app-password generated into $AZ_KEY_VAULT"
else
  kv_secret pg-jeffi-app-password | tr -d '\n' > "$d/pw"
fi
[ -s "$d/pw" ] || { echo "pg-jeffi-app-password is not readable in $AZ_KEY_VAULT" >&2; exit 1; }

say "Roles, grants and password"
bash "$REPO/deploy/k8s/db/15-app-roles.sh" --yes

say "Check as jeffi_app"
tunnel
sed 's/[\\:]/\\&/g' "$d/pw" | { printf '*:*:*:jeffi_app:'; cat; } > "$d/pgpass"
japp() { PGPASSFILE=$d/pgpass psql "host=$PG_ADDR port=$AZ_PG_PORT dbname=jeffi_stores user=jeffi_app sslmode=$AZ_PG_SSLMODE" -v ON_ERROR_STOP=1 "$@"; }
japp -At -c "select current_user, (select count(*) from products)"
if japp -q -c "CREATE TABLE jeffi_app_probe (x int)" 2>/dev/null; then
  psql_master jeffi_stores -c 'DROP TABLE IF EXISTS jeffi_app_probe'
  echo "jeffi_app could CREATE TABLE (probe dropped): it must not. Services keep app_user; check CREATE on schema public." >&2
  exit 1
fi
echo "jeffi_app can't CREATE TABLE (expected)"

say "Service secrets"
AZ_KEY_VAULT=$AZ_KEY_VAULT AZ_PG_HOST=$AZ_PG_HOST bash "$(dirname "$0")/kv-sync.sh" --azure-db --apply

say "Done. Next (not run here):"
echo "  kubectl --kubeconfig ~/.kube/jeffi-azure.yaml -n jeffi rollout restart deployment"
echo "  JEFFI_CLOUD=azure bash deploy/k8s/bootstrap/store-secret.sh   # jeffi-production to jeffi-store, for the store pods"
echo "  later: rotate app_user's password (pg-app-password): the services held it until now"

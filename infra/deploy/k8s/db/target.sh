# Which flagship database the Azure scripts use (sourced by lib.sh and infra/deploy/azure/kv-sync.sh; bash 3.2):
#   pod      the self-hosted flagship-postgres pod on the core (today)
#   managed  the Azure flexible server (infra/deploy/azure/postgres)
# FLAGSHIP_DB wins when set. Otherwise the Key Vault secret flagship-db-target, which infra/deploy/azure/pg-managed/switch.sh
# and back.sh write, so CI and a Mac follow the switch without a change anywhere else. No such secret: pod. A vault
# that can't be read is an error, never a silent pod.
AZ_KEY_VAULT=${AZ_KEY_VAULT:-jeffi-prod-kv}
AZ_PG_POD_HOST=${AZ_PG_POD_HOST:-flagship-postgres.jeffi.svc.cluster.local}
AZ_PG_MANAGED_HOST=${AZ_PG_MANAGED_HOST:-jeffi-prod-pg.postgres.database.azure.com}
FLAGSHIP_DB_SECRET=flagship-db-target

flagship_db_target() {
  local v err
  if [ -n "${FLAGSHIP_DB:-}" ]; then
    v=$FLAGSHIP_DB
  else
    err=$(mktemp "${TMPDIR:-/tmp}/db-target.XXXXXX")
    if v=$(az keyvault secret show --vault-name "$AZ_KEY_VAULT" --name "$FLAGSHIP_DB_SECRET" --query value -o tsv 2>"$err"); then
      rm -f "$err"
    elif grep -q SecretNotFound "$err"; then
      rm -f "$err"; v=pod
    else
      sed 's/^/  /' "$err" >&2; rm -f "$err"
      echo "Could not read $FLAGSHIP_DB_SECRET from $AZ_KEY_VAULT; set FLAGSHIP_DB=pod or managed to choose" >&2
      return 1
    fi
  fi
  v=$(printf '%s' "$v" | tr -d '[:space:]')
  case $v in
    pod|managed) echo "$v" ;;
    *) echo "FLAGSHIP_DB must be pod or managed, not '$v'" >&2; return 1 ;;
  esac
}

# The host the services connect to for a target.
flagship_db_host() {
  case ${1:-} in
    pod) echo "$AZ_PG_POD_HOST" ;;
    managed) echo "$AZ_PG_MANAGED_HOST" ;;
    *) echo "flagship_db_host: pod or managed, not '${1:-}'" >&2; return 1 ;;
  esac
}

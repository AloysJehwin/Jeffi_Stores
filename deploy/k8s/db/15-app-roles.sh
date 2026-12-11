#!/bin/bash
# Give the services their own database login. As the master (MASTER_ROLE in lib.sh), apply app-roles.sql: jeffi_app
# (rows only: SELECT/INSERT/UPDATE/DELETE, no DDL; new tables app_user creates get the same grants) and the NOLOGIN
# jeffi_scenario_reader (SELECT on the campaign-scenario allowlist, scenario-tables.json). release-db.sh runs it after
# the schema steps, so every release refreshes the grants. On Azure, jeffi_app's password is set from the Key Vault
# secret pg-jeffi-app-password when it exists (created once by deploy/azure/pg-app-role.sh: the CI identity only reads
# the vault); until then the role cannot log in and the services keep app_user. Idempotent.
# Usage: bash deploy/k8s/db/15-app-roles.sh [--dry-run] [--yes]
source "$(dirname "$0")/lib.sh"
refuse_if_aws_retired
mkdir -p "$OUT_DIR"
tunnel

LIST=$REPO/packages/store-core/src/lib/campaigns/scenario-tables.json
[ -s "$LIST" ] || { echo "$LIST is missing or empty" >&2; exit 1; }
TABLES=$(python3 -I -c 'import json, re, sys
t = json.load(open(sys.argv[1]))
ok = isinstance(t, list) and t and all(isinstance(x, str) and re.fullmatch(r"[a-z_][a-z0-9_]*", x) for x in t)
sys.exit("scenario-tables.json must be a non-empty array of table names") if not ok else print("{" + ",".join(t) + "}")' "$LIST")
NTABLES=$(python3 -I -c 'import json, sys; print(len(json.load(open(sys.argv[1]))))' "$LIST")

q() { psql_master jeffi_stores -At "$@"; }
# Public tables jeffi_app lacks any of SELECT/INSERT/UPDATE/DELETE on (only when the role exists).
lacking() { q -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT (has_table_privilege('jeffi_app', c.oid, 'SELECT')
    AND has_table_privilege('jeffi_app', c.oid, 'INSERT') AND has_table_privilege('jeffi_app', c.oid, 'UPDATE')
    AND has_table_privilege('jeffi_app', c.oid, 'DELETE'))"; }
can_create() { q -c "SELECT has_schema_privilege('jeffi_app', 'public', 'CREATE')"; }

say "Service roles in jeffi_stores"
for r in jeffi_app jeffi_scenario_reader; do
  row=$(q -c "SELECT rolcanlogin FROM pg_roles WHERE rolname = '$r'")
  case $row in
    t) echo "$r: exists, can log in" ;;
    f) echo "$r: exists, cannot log in" ;;
    *) echo "$r: does not exist" ;;
  esac
done
if [ "$(q -c "SELECT to_regrole('jeffi_app') IS NOT NULL")" = t ]; then
  echo "public tables jeffi_app lacks any DML on: $(lacking); CREATE on schema public: $(can_create)"
fi
echo "scenario allowlist: $NTABLES tables ($LIST)"
if $DRY_RUN; then
  echo "Dry run: would apply app-roles.sql (migrator app_user) as $MASTER_ROLE$([ "$CLOUD" = azure ] && ! $REHEARSAL && echo ", then set jeffi_app's password from pg-jeffi-app-password if it exists in $AZ_KEY_VAULT")."
  exit 0
fi
confirm "Create or refresh jeffi_app and jeffi_scenario_reader and their grants?"

psql_master jeffi_stores -1 -q -v migrator=app_user -v tables="$TABLES" -f "$REPO/deploy/k8s/db/app-roles.sql"
echo "app-roles.sql applied"

if [ "$CLOUD" = azure ] && ! $REHEARSAL; then
  umask 077
  d=$(mktemp -d); on_exit "rm -rf '$d'"
  kv_secret pg-jeffi-app-password 2>/dev/null | tr -d '\n' > "$d/pw" || true
  if [ -s "$d/pw" ]; then
    # The password reaches psql as a variable over stdin, so it is in neither argv, the environment nor the log.
    {
      printf '\\set pw `cat %s`\n' "$d/pw"
      echo "SELECT format('ALTER ROLE jeffi_app PASSWORD %L', :'pw') \\gexec"
    } | psql_master postgres -q
    echo "jeffi_app's password set from pg-jeffi-app-password"
  else
    echo "pg-jeffi-app-password is not in $AZ_KEY_VAULT: jeffi_app has no password yet, so it can't log in and the services keep app_user (deploy/azure/pg-app-role.sh)"
  fi
fi

say "Check"
miss=$(lacking); create=$(can_create)
# -c does not interpolate psql variables, so this one goes over stdin.
seen=$(q -v tables="$TABLES" <<'SQL'
SELECT count(*) FROM unnest(:'tables'::text[]) t WHERE to_regclass(format('public.%I', t)) IS NOT NULL
  AND has_table_privilege('jeffi_scenario_reader', format('public.%I', t), 'SELECT')
SQL
)
echo "tables jeffi_app still lacks DML on: $miss (expect 0)"
echo "jeffi_app CREATE on schema public: $create (expect f)"
echo "jeffi_scenario_reader can SELECT $seen of $NTABLES allowlisted tables"
[ "$miss" = 0 ] && [ "$create" = f ] || { echo "jeffi_app's grants are wrong" >&2; exit 3; }

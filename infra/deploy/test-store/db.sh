#!/bin/bash
# The test store's platform database at this commit: an empty one is loaded from the schema files; one that exists is
# brought up by live's own release steps (schema diff, file migrations, app roles). Runs in the tools container; the
# store's own database is store.ts's and the controller's fan-out's.
set -euo pipefail
cd "$(dirname "$0")/../../.."
export PGSSLMODE=verify-full PGSSLROOTCERT=/run/test-store/ca.pem
server="postgresql://postgres:$(cat "$PLATFORM_DB_PASSWORD_FILE")@platform-db:5432"
url=$server/jeffi_stores
q() { psql "$url" -v ON_ERROR_STOP=1 -qAt "$@"; }
files() { node infra/scripts/db-files.mjs "$@"; }

# The last thing a first load writes is the list of migrations, so a load that stopped half way counts as new.
loaded=$(q -c "SELECT to_regclass('public.schema_migrations') IS NOT NULL")
[ "$loaded" = t ] && loaded=$(q -c 'SELECT count(*) > 0 FROM schema_migrations')
if [ "$loaded" = f ]; then
  echo "== New platform database"
  q -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public'
  for f in $(files platform) $(files control-plane) $(files seeds); do q -f "$f" >/dev/null; done
  { echo 'CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());'
    for f in $(files migrations); do echo "INSERT INTO schema_migrations (filename) VALUES ('$(basename "$f")');"; done; } | q -1 -f -
else
  psql "$server/postgres" -v ON_ERROR_STOP=1 -q -c 'DROP DATABASE IF EXISTS schema_desired WITH (FORCE)' -c 'CREATE DATABASE schema_desired'
  for set in platform control-plane; do
    TARGET_URL=$url SCHEMA_TEMP_URL=$server/schema_desired bash infra/deploy/schema-diff.sh "--set=$set"
    psql "$server/postgres" -q -c 'DROP DATABASE schema_desired WITH (FORCE)' -c 'CREATE DATABASE schema_desired'
  done
  # As 12-manual.sh does on live, after both sets: what the diff never adds (foreign keys, triggers).
  q -f infra/deploy/k8s/db/manual.sql >/dev/null
  DATABASE_URL=$url bash infra/deploy/run-migrations.sh
fi

tables=$(python3 -I -c 'import json, sys; print("{" + ",".join(json.load(open(sys.argv[1]))) + "}")' infra/shared/store-core/src/lib/campaigns/scenario-tables.json)
q -1 -v migrator=postgres -v tables="$tables" -f infra/deploy/k8s/db/app-roles.sql >/dev/null
q -v pw="$(cat "$OUT/app-db.pw")" <<<"ALTER ROLE jeffi_app PASSWORD :'pw'"
# The platform's message templates, which every store's messaging service reads here: live's 50-seeds.sh, after its rollout.
for script in seed-catalog.ts 'refresh-email-catalog.ts --apply'; do
  (cd messaging-service && MESSAGING_DATABASE_URL=$url DB_SSL=verify DB_SSL_CA=$PGSSLROOTCERT node --import tsx infra/scripts/$script)
done
echo "platform database ready: $(q -c "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'") tables"

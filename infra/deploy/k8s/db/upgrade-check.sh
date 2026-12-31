#!/bin/bash
# Both database stages of a release on a copy of what is live: the live version's schema files with made-up rows in
# every table, then this commit's own steps. The main database goes through release-db.sh --flagship while pages and
# edits go on, a store's database through the fan-out's own code (upgrade-store.ts). Fails when a step fails, a page
# fails or waits over 5 s, something is left to apply, or a migration can't run twice (a retry starts a file over).
# What the release leaves different from the schema files (16-structure.sh) is named, not failed.
# CI runs it on every pull request and before a release's approval, so a migration needs no mark on the pull request.
# Usage: UPGRADE_PG=postgresql://<superuser>:<password>@127.0.0.1:<port>/postgres bash infra/deploy/k8s/db/upgrade-check.sh <live commit>
# Needs an empty throwaway Postgres with pgvector (roles and databases are created in it), node_modules and python3.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
BASE=${1:?the live commit}
export REHEARSAL=true REHEARSAL_PW=upgrade REHEARSAL_TEMP_DB=upgrade_desired RELEASE_DB_AGAIN=1
export PGHOST=127.0.0.1 PGSSLMODE=disable JEFFI_CLOUD=aws FLAGSHIP_CLOUD=''
PGPORT=$(sed -E 's#.*:([0-9]+)/.*#\1#' <<<"${UPGRADE_PG:?}"); export PGPORT
W=$(mktemp -d); export OUT_DIR=$W/out
PIDS=()
stop() { [ ${#PIDS[@]} = 0 ] || { kill "${PIDS[@]}"; wait "${PIDS[@]}"; } 2>/dev/null || true; PIDS=(); }
trap 'stop; rm -rf "$W"' EXIT
url() { echo "postgresql://${2:-app_user}:$REHEARSAL_PW@127.0.0.1:$PGPORT/$1"; }
run() { psql "$1" -v ON_ERROR_STOP=1 -qAt "${@:2}"; }
fail() { echo "::error::$1"; exit 1; }
say() { echo; echo "== $*"; }

live_db() { # live_db <database> <schema set>...: as the live version's files make it
  local db=$1; shift
  run "$UPGRADE_PG" -c "CREATE DATABASE $db OWNER app_user"
  (cd "$W/live" && node "$TOOL" platform | grep 'extensions\.sql$' | xargs cat) | run "$(url "$db" postgres)"
  for s in "$@"; do (cd "$W/live" && node "$TOOL" "$s"); done | awk '!seen[$0]++ && !/extensions\.sql$/' | (cd "$W/live" && xargs cat) > "$W/$db.sql"
  run "$(url "$db")" -f "$W/$db.sql" 2>&1 | { grep ERROR || true; }
  run "$(url "$db" postgres)" -f infra/deploy/k8s/db/upgrade-fill.sql 2>&1 | sed -nE 's/.*WARNING: +//p'
  { echo "CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());"
    (cd "$W/live" && node "$TOOL" migrations) | sed "s#.*/##; s#..*#INSERT INTO schema_migrations (filename) VALUES ('&') ON CONFLICT DO NOTHING;#"
  } | run "$(url "$db")" 2>/dev/null
}

say "A copy of what is live: ${BASE:0:9}"
mkdir "$W/live"
git archive "$BASE" $(git ls-tree -r --name-only "$BASE" | grep -E '(^|/)database/|(^|/)db-files\.mjs$') | tar -x -C "$W/live"
TOOL=$(cd "$W/live" && find . -name db-files.mjs -not -path '*/node_modules/*' | head -1) # where that version keeps it
run "$UPGRADE_PG" -c "CREATE ROLE postgres LOGIN SUPERUSER PASSWORD '$REHEARSAL_PW'" -c "CREATE ROLE app_user LOGIN PASSWORD '$REHEARSAL_PW'"
live_db jeffi_stores platform control-plane
live_db upgrade_store tenant
APP=$(url jeffi_stores)
run "$APP" -c "CREATE SCHEMA upgrade_check" -c "CREATE TABLE upgrade_check.before AS SELECT filename FROM schema_migrations" # not in public, which is compared

PAGE="BEGIN; SELECT count(*) FROM public.products; SELECT count(*) FROM public.products p JOIN public.categories c ON c.id = p.category_id;
SELECT count(*) FROM public.orders o LEFT JOIN public.order_items i ON i.order_id = o.id; COMMIT; SELECT pg_sleep(0.02);"
EDIT="UPDATE public.products SET updated_at = now() WHERE id = (SELECT id FROM public.products ORDER BY random() LIMIT 1); SELECT pg_sleep(0.2);"
visit() { { echo '\timing on'; yes "$1"; } 2>/dev/null | psql "$APP" -qAt > "$W/visit-$2.log" 2>&1 & PIDS+=($!); }
for i in 1 2 3 4; do visit "$PAGE" "$i"; done
visit "$EDIT" edit

say "The main database: the release's own stage, with pages and edits going on"
bash infra/deploy/k8s/db/release-db.sh --flagship --yes > "$W/stage.log" 2>&1 || { stop; grep -v NOTICE "$W/stage.log" | tail -40; fail "The database stage fails on a copy of what is live"; }
stop
plan=$(sed -nE 's/.*NOTICE: +([0-9]+) statement\(s\) applied.*/\1/p' "$W/stage.log" | awk '{ n += $1 } END { print n + 0 }')
new=$(run "$APP" -c "SELECT count(*) FROM schema_migrations WHERE filename NOT IN (SELECT filename FROM upgrade_check.before)")
read -r visits slowest <<<"$(cat "$W"/visit-*.log | awk '/^Time:/ { n++; if ($2 + 0 > m) m = $2 + 0 } END { printf "%d %.1f", n, m / 1000 }')"
echo "$plan schema statement(s) and $new migration(s) applied; $visits statements by pages and edits meanwhile, the slowest took $slowest s" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
grep -hE '(^|: )(ERROR|FATAL):' "$W"/visit-*.log | sort | uniq -c > "$W/errors.txt" || true
[ ! -s "$W/errors.txt" ] || { cat "$W/errors.txt"; fail "Pages failed while the database changed"; }
awk "BEGIN { exit !($slowest <= 5) }" || fail "A page waited $slowest s for the database"
! grep '^Not applied' "$W/stage.log" || fail "The schema step left something out"

# The copy started as the live version's files say, so each line here is a change no step brings to a database that exists.
say "Left for a migration or manual.sql (a warning, not a failure)"
cat "$OUT_DIR/structure.txt" 2>/dev/null || grep -h 'could not be compared' "$W/stage.log" || true

say "The new migrations once more"
run "$APP" -c "DELETE FROM schema_migrations WHERE filename NOT IN (SELECT filename FROM upgrade_check.before)"
DATABASE_URL=$APP RDS_HOST='' bash infra/deploy/run-migrations.sh > "$W/again.log" 2>&1 || { tail -20 "$W/again.log"; fail "A migration can't run twice: a retry starts a file over"; }
echo "$new ran twice"

say "A store's database: the fan-out's own code"
DATABASE_URL=$(url upgrade_store) node_modules/.bin/tsx infra/deploy/k8s/db/upgrade-store.ts || fail "The stores' fan-out fails on a copy of what is live"

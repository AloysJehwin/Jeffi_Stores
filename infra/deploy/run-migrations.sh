#!/bin/bash
# Migration runner — applies unapplied <service>/database/migrations/ files, all services merged, in filename order
# (infra/scripts/db-files.mjs migrations; a basename may exist once, schema_migrations records it).
# Tracks applied migrations in a schema_migrations table on RDS.
#
# Usage:
#   bash infra/deploy/run-migrations.sh             # apply pending migrations
#   bash infra/deploy/run-migrations.sh --dry-run   # show pending migrations without applying
#
# Requirements (set in environment):
#   RDS_HOST, RDS_PORT, RDS_USER, RDS_DB, AWS_REGION (for IAM auth)
#   or DATABASE_URL (for direct connection)

set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
MIGRATION_FILES=$(node "$REPO/infra/scripts/db-files.mjs" migrations --abs)
DRY_RUN=false

for arg in "$@"; do
  [[ "$arg" == "--dry-run" ]] && DRY_RUN=true
done

# ── Build psql connection args ────────────────────────────────────────────────

if [[ -n "${RDS_HOST:-}" ]]; then
  PGPASSWORD=$(aws rds generate-db-auth-token \
    --hostname "$RDS_HOST" \
    --port "${RDS_PORT:-5432}" \
    --region "${AWS_REGION:-us-east-1}" \
    --username "$RDS_USER")
  export PGPASSWORD
  # The token is signed for RDS_HOST:RDS_PORT; through a tunnel the connection goes to RDS_CONNECT_HOST:RDS_CONNECT_PORT.
  PSQL_ARGS="-h ${RDS_CONNECT_HOST:-$RDS_HOST} -p ${RDS_CONNECT_PORT:-${RDS_PORT:-5432}} -U $RDS_USER -d $RDS_DB"
  SSL_ENV="PGSSLMODE=require"
else
  PSQL_ARGS="-d ${DATABASE_URL}"
  SSL_ENV=""
fi

# A file waits 20s for a table live traffic holds, then lets go and starts over (every file is safe to run twice).
source "$REPO/infra/deploy/k8s/db/retry-locks.sh"
export PGOPTIONS="${PGOPTIONS:-} -c lock_timeout=20s"

psql_cmd() {
  env $SSL_ENV psql $PSQL_ARGS -v ON_ERROR_STOP=1 "$@"
}

# ── Ensure tracking table exists ─────────────────────────────────────────────

psql_cmd -c "
  CREATE TABLE IF NOT EXISTS schema_migrations (
    filename   TEXT        PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
" > /dev/null

# ── Collect pending migrations ────────────────────────────────────────────────

APPLIED=$(psql_cmd -t -A -c "SELECT filename FROM schema_migrations ORDER BY filename;")

PENDING=()
while IFS= read -r f; do
  [ -n "$f" ] || continue
  name=$(basename "$f")
  if ! echo "$APPLIED" | grep -qx "$name"; then
    PENDING+=("$f")
  fi
done <<< "$MIGRATION_FILES"

if [[ ${#PENDING[@]} -eq 0 ]]; then
  echo "No pending migrations."
  exit 0
fi

echo "Pending migrations (${#PENDING[@]}):"
for f in "${PENDING[@]}"; do
  echo "  + $(basename "$f")"
done

if [[ "$DRY_RUN" == "true" ]]; then
  echo ""
  echo "Dry run — nothing applied."
  exit 0
fi

# ── Apply each pending migration in order ─────────────────────────────────────

for f in "${PENDING[@]}"; do
  name=$(basename "$f")
  echo ""
  echo ">> Applying: $name"
  retry_locks psql_cmd -f "$f" || exit 3
  psql_cmd -c "INSERT INTO schema_migrations (filename) VALUES ('$name');" > /dev/null
  echo "   Done: $name"
done

echo ""
echo "All migrations applied."

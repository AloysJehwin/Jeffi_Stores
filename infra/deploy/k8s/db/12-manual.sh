#!/bin/bash
# On jeffi_stores: the functions it kept in an earlier version (functions.mjs), then manual.sql, the foreign keys, triggers
# and the column change the schema diff never applies. After both sets of the diff (10-platform-schema.sh, then the control
# plane's), because it names tables of either. Idempotent.
# Usage: bash infra/deploy/k8s/db/12-manual.sh [--dry-run] [--yes]
source "$(dirname "$0")/lib.sh"
if $DRY_RUN; then echo "Dry run: would apply infra/deploy/k8s/db/functions.mjs and manual.sql."; exit 0; fi
tunnel
confirm "Apply infra/deploy/k8s/db/manual.sql (functions, foreign keys and triggers; safe to run twice)?"
say "manual.sql"
mkdir -p "$OUT_DIR"
node "$REPO/infra/deploy/k8s/db/functions.mjs" >"$OUT_DIR/functions.sql"
manual() { PGOPTIONS='-c lock_timeout=20s' psql_app jeffi_stores -q -f "$OUT_DIR/functions.sql" -f "$REPO/infra/deploy/k8s/db/manual.sql"; }
retry_locks manual

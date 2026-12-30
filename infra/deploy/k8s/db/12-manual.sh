#!/bin/bash
# manual.sql on jeffi_stores: the foreign keys, triggers and the column change the schema diff never applies. After both
# sets of the diff (10-platform-schema.sh, then the control plane's), because it names tables of either. Idempotent.
# Usage: bash infra/deploy/k8s/db/12-manual.sh [--dry-run] [--yes]
source "$(dirname "$0")/lib.sh"
if $DRY_RUN; then echo "Dry run: would apply infra/deploy/k8s/db/manual.sql."; exit 0; fi
tunnel
confirm "Apply infra/deploy/k8s/db/manual.sql (foreign keys and triggers; safe to run twice)?"
say "manual.sql"
manual() { PGOPTIONS='-c lock_timeout=20s' psql_app jeffi_stores -q -f "$REPO/infra/deploy/k8s/db/manual.sql"; }
retry_locks manual

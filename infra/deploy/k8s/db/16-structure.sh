#!/bin/bash
# What still differs between jeffi_stores and the schema files (platform and control-plane set) once the release's
# schema and migrations are in: changed columns, keys and indexes, foreign keys, functions, triggers. Names them, one line
# each, and changes nothing: the fix is a migration or manual.sql. release-db.sh runs it last and goes on whatever it says.
# Usage: bash infra/deploy/k8s/db/16-structure.sh [--cloud=aws|azure] [--links: the missing foreign keys as statements]
source "$(dirname "$0")/lib.sh"
mkdir -p "$OUT_DIR"
tunnel
TOOL=$REPO/infra/scripts/db-structure
say "Structure of jeffi_stores against the schema files"
PGOPTIONS='-c default_transaction_read_only=on -c statement_timeout=60s -c search_path=public' \
  psql_app jeffi_stores -XAtq -f "$TOOL.sql" > "$OUT_DIR/structure.jsonl"

# An empty database for our files, of the server's major version, as schema-diff.sh does.
if $REHEARSAL && [ -n "${REHEARSAL_TEMP_DB:-}" ]; then
  EMPTY="postgresql://postgres:$REHEARSAL_PW@127.0.0.1:$PGPORT/$REHEARSAL_TEMP_DB"
  psql "${EMPTY%/*}/postgres" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $REHEARSAL_TEMP_DB" -c "CREATE DATABASE $REHEARSAL_TEMP_DB" 2>/dev/null
else
  BOX=structure_$$
  on_exit "docker rm -fv $BOX >/dev/null 2>&1"
  docker run -d --name "$BOX" -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=temp -e POSTGRES_DB=desired "pgvector/pgvector:pg$(pg_major)" >/dev/null
  EMPTY="postgresql://postgres:temp@127.0.0.1:$(docker port "$BOX" 5432/tcp | head -1 | sed 's/.*://')/desired"
  # Over TCP: the image's first server answers on its socket only and then goes away.
  for _ in $(seq 1 30); do psql "$EMPTY" -qc 'select 1' >/dev/null 2>&1 && break; sleep 1; done
fi

flags=(); [ -n "${GITHUB_ACTIONS:-}" ] && flags+=(--warnings)
for a in "$@"; do [ "$a" = --links ] && flags+=(--links); done
node "$TOOL.mjs" compare platform "$OUT_DIR/structure.jsonl" "$EMPTY" ${flags[@]+"${flags[@]}"} | tee "$OUT_DIR/structure.txt"
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  { echo "<details><summary>Structure: $(grep -v '^::' "$OUT_DIR/structure.txt" | tail -1)</summary>"; echo; echo '```'; grep -v '^::' "$OUT_DIR/structure.txt" | head -c 60000; echo '```'; echo '</details>'; } >> "$GITHUB_STEP_SUMMARY"
fi

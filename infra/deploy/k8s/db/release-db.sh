#!/bin/bash
# The release's database changes, before any service rolls: ci.yml's DB stage runs it (one job per target, side
# by side), or run it by hand. Targets:
#   --flagship   jeffi_stores, the platform set: --schema is 10-platform-schema.sh (table ownership, the additive
#                diff of every <service>/database/ and platform-only/), then the control-plane diff and its plan
#                seed, 12-manual.sh (manual.sql: foreign keys, triggers) and 15-app-roles.sh (the jeffi_app and
#                jeffi_scenario_reader roles and their grants); --migrations is every pending migrations/*.sql (schema_migrations),
#                then 16-structure.sh names what still differs from the schema files (warnings only).
#   --tenants    every store tenant's own database, the tenant set (40-tenant-fanout.sh): the desired-state
#                fan-out and the tenant migrations, run in a one-off Job from the release's controller image
#                (local-<image sha of HEAD>; CI's Images stage or release.sh --build-only pushes it first).
# Neither target: both, the flagship first. Neither --schema nor --migrations: both, schema first.
# --dry-run shows the SQL (flagship) or validates the Job (tenants) and applies nothing; --yes skips the prompts (CI).
# Usage: bash infra/deploy/k8s/db/release-db.sh [--flagship] [--tenants] [--schema] [--migrations] [--dry-run] [--yes] [--cloud=aws|azure]
# --cloud=aws (default) or --cloud=azure: the cluster and flagship database (infra/docs/plans/AZURE_MOVE_AND_AI_GATEWAY_PLAN.md).
# Azure: the self-hosted flagship Postgres pod through a kubectl port-forward, app_user's password from Key Vault
# (lib.sh). --tenants there needs FLAGSHIP_CLOUD=azure: until the cutover the stores and the controller that reaches
# their databases are in the AWS cluster. After it (FLAGSHIP_CLOUD=azure) the AWS side is refused.
source "$(dirname "$0")/lib.sh"
refuse_if_aws_retired
# Every step is safe to repeat, so in CI (--yes) a run that fails is started once more: a dropped port-forward or a
# registry that did not answer must not stop a release.
if $YES && ! $DRY_RUN && [ -z "${RELEASE_DB_AGAIN:-}" ]; then
  export RELEASE_DB_AGAIN=1
  bash "$0" "$@" && exit 0
  echo "The database step failed (above). Once more in 30 s." >&2; sleep 30
  exec bash "$0" "$@"
fi
FLAGSHIP=false; TENANTS=false; SCHEMA=false; MIGRATIONS=false
for a in "$@"; do case $a in
  --flagship) FLAGSHIP=true ;; --tenants) TENANTS=true ;; --schema) SCHEMA=true ;; --migrations) MIGRATIONS=true ;;
esac; done
if [ "$CLOUD" = azure ] && [ "$FLAGSHIP_CLOUD" != azure ]; then
  $TENANTS && { echo "release-db: the stores are in the AWS cluster until the cutover (FLAGSHIP_CLOUD=azure); run --tenants without --cloud=azure" >&2; exit 2; }
  FLAGSHIP=true
fi
$FLAGSHIP || $TENANTS || { FLAGSHIP=true; TENANTS=true; }
$SCHEMA || $MIGRATIONS || { SCHEMA=true; MIGRATIONS=true; }
mkdir -p "$OUT_DIR"
pass=(); $DRY_RUN && pass+=(--dry-run); $YES && pass+=(--yes)

if [ "$CLOUD" = azure ] && $SCHEMA && ! $REHEARSAL; then
  say "What the release's programs read is in the cluster or comes with it"
  k8s_tunnel
  kubectl -n jeffi get configmap,secret -o go-template='{{range .items}}{{.kind}} {{.metadata.name}}{{range $k, $v := .data}} {{$k}}{{end}}{{"\n"}}{{end}}' > "$OUT_DIR/there.txt"
  platform_manifests "local-$(image_sha)" | kubectl create --dry-run=client -f - -o json | python3 -I "$REPO/infra/deploy/k8s/bootstrap/release-refs.py" "$OUT_DIR/there.txt"
fi

if $FLAGSHIP; then
  tunnel
  if $SCHEMA; then
    bash "$REPO/infra/deploy/k8s/db/10-platform-schema.sh" ${pass[@]+"${pass[@]}"}
    say "Control-plane schema diff for jeffi_stores"
    schema_diff jeffi_stores --set=control-plane --dry-run
    if ! $DRY_RUN; then
      confirm "Apply the control-plane diff above and re-seed the plans?"
      schema_diff jeffi_stores --set=control-plane
    fi
    bash "$REPO/infra/deploy/k8s/db/12-manual.sh" ${pass[@]+"${pass[@]}"}
    bash "$REPO/infra/deploy/k8s/db/15-app-roles.sh" ${pass[@]+"${pass[@]}"}
  fi
  if $MIGRATIONS; then
    say "File migrations on jeffi_stores (every <service>/database/migrations and platform-only/migrations)"
    flag=(); $DRY_RUN && flag=(--dry-run)
    if $REHEARSAL; then
      RDS_HOST='' DATABASE_URL="postgresql://app_user:$REHEARSAL_PW@127.0.0.1:$PGPORT/jeffi_stores" bash "$REPO/infra/deploy/run-migrations.sh"
    elif [ "$CLOUD" = azure ]; then # password from PGPASSFILE
      RDS_HOST='' PGSSLMODE=$AZ_PG_SSLMODE DATABASE_URL="$(az_url app_user jeffi_stores)" \
        bash "$REPO/infra/deploy/run-migrations.sh" ${flag[@]+"${flag[@]}"}
    else
      RDS_HOST=$RDS_HOST RDS_PORT=5432 RDS_CONNECT_HOST=127.0.0.1 RDS_CONNECT_PORT=$PORT RDS_USER=app_user RDS_DB=jeffi_stores \
        bash "$REPO/infra/deploy/run-migrations.sh" ${flag[@]+"${flag[@]}"}
    fi
    # Reads only, and never holds a release up.
    bash "$REPO/infra/deploy/k8s/db/16-structure.sh" || echo "${GITHUB_ACTIONS:+::warning::}The database's structure could not be compared with the schema files (above); the release goes on." >&2
  fi
fi

if $TENANTS; then
  half=(); $SCHEMA && ! $MIGRATIONS && half=(--schema); $MIGRATIONS && ! $SCHEMA && half=(--migrations)
  $DRY_RUN || confirm "Apply the tenant schema set and tenant migrations to every store's database?"
  bash "$REPO/infra/deploy/k8s/db/40-tenant-fanout.sh" "$(image_sha)" ${half[@]+"${half[@]}"} ${pass[@]+"${pass[@]}"}
fi
say "Done. SQL and logs: $OUT_DIR"

#!/bin/bash
# The controller's Azure bill reader (controller-service/src/lib/costs/azure.ts), Azure side: gives the app registration
# the built-in role "Cost Management Reader" on the subscription, so it can read costs and nothing else.
# COSTS_AZURE_CLIENT_ID defaults to the team-access app; COSTS_AZURE_SUBSCRIPTION_ID to the current az subscription.
# Dry run by default; --apply creates the assignment (idempotent: skipped when it exists).
# Usage: bash infra/deploy/azure/costs.sh [--apply]
set -euo pipefail
ROLE="Cost Management Reader"
CLIENT_ID=${COSTS_AZURE_CLIENT_ID:-159f3238-5b53-4bfc-89ad-571ff6c704a7}
APPLY=false
for a in "$@"; do case $a in --apply) APPLY=true ;; *) echo "unknown argument $a" >&2; exit 2 ;; esac; done
SUB=${COSTS_AZURE_SUBSCRIPTION_ID:-$(az account show --query id -o tsv)}
TENANT=$(az account show --query tenantId -o tsv)
SCOPE=/subscriptions/$SUB
SP=$(az ad sp list --filter "appId eq '$CLIENT_ID'" --query '[0].id' -o tsv)
[ -n "$SP" ] || { echo "no service principal for app $CLIENT_ID in tenant $TENANT" >&2; exit 1; }
ROLE_ID=$(az role definition list --name "$ROLE" --query '[0].name' -o tsv)
[ -n "$ROLE_ID" ] || { echo "role $ROLE not found" >&2; exit 1; }

echo "== $ROLE for app $CLIENT_ID (sp $SP) at $SCOPE"
have=$(az role assignment list --assignee "$SP" --scope "$SCOPE" --role "$ROLE_ID" --query 'length(@)' -o tsv)
[[ $have =~ ^[0-9]+$ ]] || { echo "could not list role assignments (got '$have')" >&2; exit 1; }
if [ "$have" -gt 0 ]; then
  echo "assignment: already exists"
elif ! $APPLY; then
  echo "Dry run: would assign $ROLE (--apply)."; exit 0
else
  az role assignment create --assignee-object-id "$SP" --assignee-principal-type ServicePrincipal --role "$ROLE_ID" --scope "$SCOPE" \
    --description "Controller bill reader: Cost Management read only" --output none
  echo "assignment: created"
fi
echo
echo "Settings for the controller (they fall back to the TEAM_AZURE_* settings):"
echo "  COSTS_AZURE_TENANT_ID=$TENANT"
echo "  COSTS_AZURE_CLIENT_ID=$CLIENT_ID"
echo "  COSTS_AZURE_SUBSCRIPTION_ID=$SUB"

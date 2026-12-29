#!/bin/bash
# The controller's Azure team-access connector (controller-service/src/lib/team-access/connectors/azure.ts), Azure side:
#   app "jeffi-team-access"   single-tenant Entra app + service principal; Microsoft Graph application permission
#                             User.Invite.All (guest invitations only), with admin consent (--consent)
#   federated credential      the controller pod's service-account token (issuer oidc.jeffistores.in): no client secret
#   RBAC                      Role Based Access Control Administrator at each allowlisted scope, with a condition that
#                             allows only the allowlisted roles, for principal type User (write and delete)
#   activity                  Monitoring Reader at each allowlisted resource group, so the controller reads the
#                             Activity Log there for its members' activity (read only)
# TEAM_AZURE_ROLES (Role@scope, comma separated; default Reader@jeffi-prod-cin) must match the controller's setting.
# Dry run by default; --apply creates or updates (idempotent). --consent also grants the admin consent (Global Admin).
# Usage: bash infra/deploy/azure/team-access.sh [--apply] [--consent]
set -euo pipefail
APP=jeffi-team-access
ISSUER=${OIDC_ISSUER:-https://oidc.jeffistores.in}
SUBJECT=${CONTROLLER_SA:-system:serviceaccount:jeffi:jeffi-stores-controller-service}
ROLES=${TEAM_AZURE_ROLES:-Reader@jeffi-prod-cin}
GRAPH=00000003-0000-0000-c000-000000000000
RBAC_ADMIN=f58310d9-a9f6-439a-9e8d-f62e7b41a168
MONITORING_READER=43d0d8ad-25c7-4714-9337-8ba259a9fe05
APPLY=false CONSENT=false
for a in "$@"; do case $a in --apply) APPLY=true ;; --consent) CONSENT=true ;; *) echo "unknown argument $a" >&2; exit 2 ;; esac; done
SUB=$(az account show --query id -o tsv)
TENANT=$(az account show --query tenantId -o tsv)

role_guid() { case $1 in
  Reader) echo acdd72a7-3385-48ef-bd42-f606fba81ae7 ;;
  'Key Vault Secrets User') echo 4633458b-17de-408a-b874-0445c86b69e6 ;;
  'Key Vault Reader') echo 21090545-7ca7-4776-b22c-e363652d74d2 ;;
  'Monitoring Reader') echo 43d0d8ad-25c7-4714-9337-8ba259a9fe05 ;;
  *) return 1 ;;
esac; }
scope_id() { case $1 in
  /subscriptions/*) echo "$1" ;;
  */*) echo "/subscriptions/$SUB/resourceGroups/${1%%/*}/providers/Microsoft.KeyVault/vaults/${1#*/}" ;;
  *) echo "/subscriptions/$SUB/resourceGroups/$1" ;;
esac; }
# Scope -> space-separated role GUIDs allowed there (bash 3.2: two parallel lists).
SCOPES=() GUIDS=()
IFS=',' read -ra entries <<<"$ROLES"
for e in "${entries[@]}"; do
  e=$(echo "$e" | sed 's/^ *//; s/ *$//'); r=${e%@*}; s=${e#*@}
  g=$(role_guid "$r") || { echo "skipping $e: $r is not an allowlisted role" >&2; continue; }
  id=$(scope_id "$s"); found=false
  for i in "${!SCOPES[@]}"; do [ "${SCOPES[$i]}" = "$id" ] && { GUIDS[$i]="${GUIDS[$i]} $g"; found=true; }; done
  $found || { SCOPES+=("$id"); GUIDS+=("$g"); }
done
condition() { # <space-separated role GUIDs>
  local set; set=$(echo "$1" | sed 's/^ *//; s/ /, /g')
  printf '%s' "((!(ActionMatches{'Microsoft.Authorization/roleAssignments/write'})) OR (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {$set} AND @Request[Microsoft.Authorization/roleAssignments:PrincipalType] ForAnyOfAnyValues:StringEqualsIgnoreCase {'User'})) AND ((!(ActionMatches{'Microsoft.Authorization/roleAssignments/delete'})) OR (@Resource[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {$set} AND @Resource[Microsoft.Authorization/roleAssignments:PrincipalType] ForAnyOfAnyValues:StringEqualsIgnoreCase {'User'}))"
}

echo "== $APP in tenant $TENANT, subscription $SUB"
INVITE=$(az ad sp show --id $GRAPH --query "appRoles[?value=='User.Invite.All'].id | [0]" -o tsv)
for i in "${!SCOPES[@]}"; do echo "-- RBAC Administrator at ${SCOPES[$i]}"; echo "   condition: $(condition "${GUIDS[$i]}")"; done
rg_of() { echo "$1" | cut -d/ -f1-5; }
RGS=(); for s in "${SCOPES[@]}"; do r=$(rg_of "$s"); [[ " ${RGS[*]} " == *" $r "* ]] || RGS+=("$r"); done
for r in "${RGS[@]}"; do echo "-- Monitoring Reader (activity) at $r"; done
if ! $APPLY; then
  echo "-- app $APP: Graph User.Invite.All ($INVITE)$($CONSENT && echo ' + admin consent'); federated credential $ISSUER $SUBJECT"
  echo "Dry run: nothing created (--apply)."; exit 0
fi

APP_ID=$(az ad app list --display-name "$APP" --query '[0].appId' -o tsv)
if [ -z "$APP_ID" ]; then
  APP_ID=$(az ad app create --display-name "$APP" --sign-in-audience AzureADMyOrg --query appId -o tsv)
  echo "app: created $APP_ID"
fi
SP=$(az ad sp list --filter "appId eq '$APP_ID'" --query '[0].id' -o tsv)
[ -n "$SP" ] || SP=$(az ad sp create --id "$APP_ID" --query id -o tsv)
az ad app permission add --id "$APP_ID" --api $GRAPH --api-permissions "$INVITE=Role" --only-show-errors >/dev/null
if $CONSENT; then
  GRAPH_SP=$(az ad sp show --id $GRAPH --query id -o tsv)
  have=$(az rest --method get --url "https://graph.microsoft.com/v1.0/servicePrincipals/$SP/appRoleAssignments" --query "value[?appRoleId=='$INVITE'] | length(@)" -o tsv)
  if [ "$have" = 0 ]; then
    az rest --method post --url "https://graph.microsoft.com/v1.0/servicePrincipals/$SP/appRoleAssignments" \
      --body "{\"principalId\":\"$SP\",\"resourceId\":\"$GRAPH_SP\",\"appRoleId\":\"$INVITE\"}" --output none
    echo "consent: User.Invite.All granted"
  else echo "consent: already granted"; fi
fi
if [ -z "$(az ad app federated-credential list --id "$APP_ID" --query "[?subject=='$SUBJECT' && issuer=='$ISSUER'].name | [0]" -o tsv)" ]; then
  az ad app federated-credential create --id "$APP_ID" --parameters \
    "{\"name\":\"controller-pod\",\"issuer\":\"$ISSUER\",\"subject\":\"$SUBJECT\",\"audiences\":[\"api://AzureADTokenExchange\"]}" --output none
  echo "federated credential: created"
fi
for i in "${!SCOPES[@]}"; do
  s=${SCOPES[$i]} c=$(condition "${GUIDS[$i]}")
  old=$(az role assignment list --assignee "$SP" --scope "$s" --role $RBAC_ADMIN --query '[0].id' -o tsv)
  [ -n "$old" ] && [ "$(az role assignment list --assignee "$SP" --scope "$s" --role $RBAC_ADMIN --query '[0].condition' -o tsv)" != "$c" ] && { az role assignment delete --ids "$old"; old=''; }
  [ -n "$old" ] || az role assignment create --assignee-object-id "$SP" --assignee-principal-type ServicePrincipal --role $RBAC_ADMIN \
    --scope "$s" --condition "$c" --condition-version 2.0 --description "Controller team access: allowlisted roles for users only" --output none
  echo "RBAC Administrator (conditioned) at $s"
done
for r in "${RGS[@]}"; do
  [ -n "$(az role assignment list --assignee "$SP" --scope "$r" --role $MONITORING_READER --query '[0].id' -o tsv)" ] ||
    az role assignment create --assignee-object-id "$SP" --assignee-principal-type ServicePrincipal --role $MONITORING_READER \
      --scope "$r" --description "Controller team access: reads the Activity Log for members' activity" --output none
  echo "Monitoring Reader (activity) at $r"
done
echo
echo "Settings for the controller:"
echo "  TEAM_AZURE_TENANT_ID=$TENANT"
echo "  TEAM_AZURE_CLIENT_ID=$APP_ID"
echo "  TEAM_AZURE_SUBSCRIPTION_ID=$SUB"
[ "$ROLES" = Reader@jeffi-prod-cin ] || echo "  TEAM_AZURE_ROLES=$ROLES"

#!/bin/bash
# The controller's AWS team-access connector (controller-service/src/lib/team-access/connectors/aws.ts), AWS side:
#   jeffi-team-boundary      managed policy: the most any team user may ever do (boundary.json); every user the
#                            connector makes carries it
#   jeffi-team-self-service  managed policy: change own password, set up own MFA (self-service.json)
#   jeffi-team-ops           managed policy: logs, CloudTrail events, reboot/start store instances (ops.json)
#   groups                   jeffi-developers (exists: + self-service), jeffi-readonly (ViewOnlyAccess + self-service),
#                            jeffi-ops (ViewOnlyAccess + jeffi-team-ops + self-service); never an admin group
#   jeffi-team-access        role assumed by the controller's service account through oidc.jeffistores.in (no keys);
#                            may only manage users under /jeffi/team/, only with the boundary, only in those groups
#                            and read CloudTrail event history (cloudtrail:LookupEvents) for the members' activity
# Dry run by default (prints what it would do); --apply creates or updates. Idempotent.
# Usage: bash infra/deploy/aws/team-access/apply.sh [--apply]
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
export AWS_REGION=${AWS_REGION:-us-east-1}
ISSUER_HOST=${OIDC_ISSUER_HOST:-oidc.jeffistores.in}
SA=${CONTROLLER_SA:-system:serviceaccount:jeffi:jeffi-stores-controller-service}
APPLY=false; for a in "$@"; do [ "$a" = --apply ] && APPLY=true; done
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
VIEW=arn:aws:iam::aws:policy/job-function/ViewOnlyAccess
doc() { sed "s/__ACCOUNT__/$ACCOUNT/g" "$DIR/$1"; }
trust() {
  cat <<JSON
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Federated":"arn:aws:iam::$ACCOUNT:oidc-provider/$ISSUER_HOST"},
 "Action":"sts:AssumeRoleWithWebIdentity",
 "Condition":{"StringEquals":{"$ISSUER_HOST:aud":"sts.amazonaws.com","$ISSUER_HOST:sub":"$SA"}}}]}
JSON
}
POLICIES=("jeffi-team-boundary|boundary.json" "jeffi-team-self-service|self-service.json" "jeffi-team-ops|ops.json")
TEAM_GROUPS=(
  "jeffi-developers|arn:aws:iam::$ACCOUNT:policy/jeffi-team-self-service"
  "jeffi-readonly|$VIEW arn:aws:iam::$ACCOUNT:policy/jeffi-team-self-service"
  "jeffi-ops|$VIEW arn:aws:iam::$ACCOUNT:policy/jeffi-team-ops arn:aws:iam::$ACCOUNT:policy/jeffi-team-self-service"
)

echo "== team access in account $ACCOUNT"
aws iam get-open-id-connect-provider --open-id-connect-provider-arn "arn:aws:iam::$ACCOUNT:oidc-provider/$ISSUER_HOST" >/dev/null ||
  { echo "the $ISSUER_HOST OIDC provider is missing: run infra/deploy/azure/irsa/aws-roles.sh --apply first" >&2; exit 1; }
if ! $APPLY; then
  for p in "${POLICIES[@]}"; do IFS='|' read -r name file <<<"$p"; echo "-- policy $name"; doc "$file"; done
  for g in "${TEAM_GROUPS[@]}"; do IFS='|' read -r name arns <<<"$g"; echo "-- group $name: $arns"; done
  echo "-- role jeffi-team-access, trust:"; trust; echo "   inline jeffi-team-access:"; doc role-policy.json
  echo "Dry run: nothing created (--apply)."; exit 0
fi

# A managed policy's new version; the oldest non-default one goes when all five slots are used.
put_policy() {
  local arn=arn:aws:iam::$ACCOUNT:policy/$1
  if aws iam get-policy --policy-arn "$arn" >/dev/null 2>&1; then
    local cur; cur=$(aws iam get-policy-version --policy-arn "$arn" --version-id "$(aws iam get-policy --policy-arn "$arn" --query Policy.DefaultVersionId --output text)" --query PolicyVersion.Document --output json)
    if [ "$(printf '%s' "$cur" | python3 -I -c 'import json,sys; print(json.dumps(json.load(sys.stdin), sort_keys=True))')" = "$(doc "$2" | python3 -I -c 'import json,sys; print(json.dumps(json.load(sys.stdin), sort_keys=True))')" ]; then echo "$1: unchanged"; return; fi
    local n; n=$(aws iam list-policy-versions --policy-arn "$arn" --query 'length(Versions)' --output text)
    if [ "$n" -ge 5 ]; then
      aws iam delete-policy-version --policy-arn "$arn" --version-id "$(aws iam list-policy-versions --policy-arn "$arn" --query 'Versions[?!IsDefaultVersion]|sort_by(@,&CreateDate)[0].VersionId' --output text)"
    fi
    aws iam create-policy-version --policy-arn "$arn" --policy-document "$(doc "$2")" --set-as-default >/dev/null
    echo "$1: updated"
  else
    aws iam create-policy --policy-name "$1" --policy-document "$(doc "$2")" --tags Key=project,Value=jeffi-stores >/dev/null
    echo "$1: created"
  fi
}
for p in "${POLICIES[@]}"; do IFS='|' read -r name file <<<"$p"; put_policy "$name" "$file"; done

for g in "${TEAM_GROUPS[@]}"; do
  IFS='|' read -r name arns <<<"$g"
  aws iam get-group --group-name "$name" >/dev/null 2>&1 || { aws iam create-group --group-name "$name" >/dev/null; echo "$name: created"; }
  for a in $arns; do aws iam attach-group-policy --group-name "$name" --policy-arn "$a"; done
  echo "$name: $(aws iam list-attached-group-policies --group-name "$name" --query 'AttachedPolicies[].PolicyName' --output text | tr '\t' ' ')"
done

if aws iam get-role --role-name jeffi-team-access >/dev/null 2>&1; then
  aws iam update-assume-role-policy --role-name jeffi-team-access --policy-document "$(trust)"
else
  aws iam create-role --role-name jeffi-team-access --assume-role-policy-document "$(trust)" --max-session-duration 3600 \
    --description "Controller team access: manages /jeffi/team/ users only ($SA)" --tags Key=project,Value=jeffi-stores >/dev/null
fi
aws iam put-role-policy --role-name jeffi-team-access --policy-name jeffi-team-access --policy-document "$(doc role-policy.json)"
echo
echo "Settings for the controller:"
echo "  TEAM_AWS_ROLE_ARN=arn:aws:iam::$ACCOUNT:role/jeffi-team-access"
echo "  TEAM_AWS_PERMISSIONS_BOUNDARY_ARN=arn:aws:iam::$ACCOUNT:policy/jeffi-team-boundary"
alias=$(aws iam list-account-aliases --query 'AccountAliases[0]' --output text)
echo "  TEAM_AWS_CONSOLE_URL=https://$([ "$alias" = None ] && echo "$ACCOUNT" || echo "$alias").signin.aws.amazon.com/console"

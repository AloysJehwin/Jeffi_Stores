#!/bin/bash
# The controller's AWS bill reader (controller-service/src/lib/costs/aws.ts), AWS side:
#   jeffi-cost-reader   role assumed by the controller's service account through oidc.jeffistores.in (no keys);
#                       may only read Cost Explorer (ce:GetCostAndUsage, GetDimensionValues, GetTags; role-policy.json)
#   cost allocation tag the tenant tag (default jeffi-tenant, which store servers and database volumes already carry) activated, so Cost Explorer can split the bill by store
# Dry run by default (prints what it would do); --apply creates or updates. Idempotent.
# Usage: bash infra/deploy/aws/costs/apply.sh [--apply]
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
export AWS_REGION=${AWS_REGION:-us-east-1}
ISSUER_HOST=${OIDC_ISSUER_HOST:-oidc.jeffistores.in}
SA=${CONTROLLER_SA:-system:serviceaccount:jeffi:jeffi-stores-controller-service}
TAG=${COSTS_AWS_TENANT_TAG:-jeffi-tenant}
ROLE=jeffi-cost-reader
APPLY=false; for a in "$@"; do [ "$a" = --apply ] && APPLY=true; done
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
trust() {
  cat <<JSON
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Federated":"arn:aws:iam::$ACCOUNT:oidc-provider/$ISSUER_HOST"},
 "Action":"sts:AssumeRoleWithWebIdentity",
 "Condition":{"StringEquals":{"$ISSUER_HOST:aud":"sts.amazonaws.com","$ISSUER_HOST:sub":"$SA"}}}]}
JSON
}

echo "== cost reader in account $ACCOUNT"
aws iam get-open-id-connect-provider --open-id-connect-provider-arn "arn:aws:iam::$ACCOUNT:oidc-provider/$ISSUER_HOST" >/dev/null ||
  { echo "the $ISSUER_HOST OIDC provider is missing: run infra/deploy/azure/irsa/aws-roles.sh --apply first" >&2; exit 1; }
if ! $APPLY; then
  echo "-- role $ROLE, trust:"; trust; echo "   inline $ROLE:"; cat "$DIR/role-policy.json"
  echo "-- cost allocation tag $TAG: activate"
  echo "Dry run: nothing created (--apply)."; exit 0
fi

if aws iam get-role --role-name $ROLE >/dev/null 2>&1; then
  aws iam update-assume-role-policy --role-name $ROLE --policy-document "$(trust)"
  echo "$ROLE: updated"
else
  aws iam create-role --role-name $ROLE --assume-role-policy-document "$(trust)" --max-session-duration 3600 \
    --description "Controller bill reader: Cost Explorer read only ($SA)" --tags Key=project,Value=jeffi-stores >/dev/null
  echo "$ROLE: created"
fi
aws iam put-role-policy --role-name $ROLE --policy-name $ROLE --policy-document "file://$DIR/role-policy.json"

# AWS lists a tag only after a resource carries it, so this can fail on a fresh account: run it again once a tenant exists.
# The call exits 0 even when it lists per-tag errors (e.g. the tag isn't known yet), so read the error list.
if errs=$(aws ce update-cost-allocation-tags-status --cost-allocation-tags-status "TagKey=$TAG,Status=Active" --query 'Errors[].[Code,Message]' --output text 2>&1) &&
  { [ -z "$errs" ] || [ "$errs" = None ]; }; then
  echo "cost allocation tag $TAG: active"
else
  echo "warning: could not activate the cost allocation tag $TAG: ${errs:-unknown error}. Re-run this script once a store resource carries the tag." >&2
fi
echo
echo "Store it: infra/scripts/team-access-secret.sh COSTS_AWS_ROLE_ARN=arn:aws:iam::$ACCOUNT:role/$ROLE   (then restart the controller)"

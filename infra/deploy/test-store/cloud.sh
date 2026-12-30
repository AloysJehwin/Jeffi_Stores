#!/bin/bash
# Create or update the test store's cloud side from an operator's machine: the AWS stack (aws.yaml: buckets, CDN, the
# box's role), the box's public signing key on that CDN, and the Azure group (azure.bicep: vault, identity). Then
# hand the names to the box. No secret passes through here. Needs `aws login`, `az login` and SSH to the box, with
# setup.sh already run there (it makes the signing key). Dry run by default: shows both changes, applies nothing.
# Usage: bash infra/deploy/test-store/cloud.sh [--apply]      RAZER_HOST (default razer-gpu), ROOT_DOMAIN, DNS_ZONE_ID
set -euo pipefail
DIR=$(cd "$(dirname "$0")" && pwd)
NAME=jeffi-test-store
BOX=${RAZER_HOST:-razer-gpu}
LOCATION=${AZURE_LOCATION:-centralindia}
export AWS_REGION=us-east-1 # CloudFront's certificates and the buckets' hosts in the pages' security rules
APPLY=false; [ "${1:-}" = --apply ] && APPLY=true
box() { ssh -o BatchMode=yes "$BOX" "sudo -n /usr/local/sbin/test-store $*"; }
out() { aws cloudformation describe-stacks --stack-name $NAME --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }

echo "== AWS stack $NAME"
params=("RootDomain=${ROOT_DOMAIN:-localhost}" "DnsZoneId=${DNS_ZONE_ID:-}")
flag=(); $APPLY || flag=(--no-execute-changeset)
aws cloudformation deploy --stack-name $NAME --template-file "$DIR/aws.yaml" --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides "${params[@]}" --tags project=jeffi-stores env=test --no-fail-on-empty-changeset ${flag[@]+"${flag[@]}"}
if ! $APPLY; then
  aws cloudformation describe-change-set --stack-name $NAME --query 'Changes[].ResourceChange.[Action,ResourceType,LogicalResourceId]' --output table \
    --change-set-name "$(aws cloudformation list-change-sets --stack-name $NAME --query 'Summaries[-1].ChangeSetName' --output text)" || true
  echo "Dry run: nothing created (--apply)."; exit 0
fi

d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
cdn=$(out CdnDomain); bucket=$(out MediaBucketName)
echo "== The box's public key on https://$cdn"
box documents "https://$cdn" > "$d/docs"
sed -n 1p "$d/docs" > "$d/openid-configuration"; sed -n 2p "$d/docs" > "$d/jwks"
python3 -I -c 'import json,sys; c=json.load(open(sys.argv[1])); k=json.load(open(sys.argv[2]))["keys"]; assert c["issuer"]==sys.argv[3] and k and all("d" not in x for x in k)' \
  "$d/openid-configuration" "$d/jwks" "https://$cdn"
aws s3 cp "$d/openid-configuration" "s3://$bucket/.well-known/openid-configuration" --content-type application/json --cache-control max-age=300
aws s3 cp "$d/jwks" "s3://$bucket/openid/v1/jwks" --content-type application/json --cache-control max-age=300
aws cloudfront create-invalidation --distribution-id "$(out CdnId)" --paths '/.well-known/*' '/openid/*' --query Invalidation.Id --output text

echo "== Azure group $NAME"
az group create -n $NAME -l "$LOCATION" --tags project=jeffi-stores env=test -o none
az deployment group create -g $NAME -n test-store -f "$DIR/azure.bicep" -p issuerUrl="https://$cdn" --query properties.outputs -o json > "$d/az.json"
az_out() { python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]]["value"])' "$d/az.json" "$1"; }

echo "== Names to the box"
cat > "$d/cloud.env" <<ENV
ISSUER=https://$cdn
AWS_ROLE_ARN=$(out RoleArn)
MEDIA_BUCKET=$bucket
PRIVATE_BUCKET=$(out PrivateBucketName)
CDN_URL=https://$cdn
AZURE_TENANT_ID=$(az_out tenantId)
AZURE_CLIENT_ID=$(az_out clientId)
AZURE_KEY_VAULT_NAME=$(az_out vaultName)
ENV
box cloud < "$d/cloud.env"
echo "Done. Next, on the box: sudo test-store release <commit>"

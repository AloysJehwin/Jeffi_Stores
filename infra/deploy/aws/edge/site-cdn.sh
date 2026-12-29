#!/bin/bash
# The site distribution (jeffistores.in, www, forms): edge page cache, WAF, Origin Shield, the origin secret and the
# error pages. Design and costs: infra/docs/plans/EDGE_CDN_RATE_LIMITING.md; runbook: infra/deploy/aws/edge/README.md.
#
#   plan      read-only: what exists, and what stage and cache-on would change
#   stage     everything except caching: origin secret (EDGE_ORIGIN_SECRET in both clouds), the X-Jeffi-Edge origin
#             header, Origin Shield, the origin request policy, the cache policies (created, not attached), the private
#             S3 bucket with the error pages, the web ACL (rate rules in Count), and the viewer-request function (the www
#             redirect, now also deleting the viewer's X-Forwarded-Host). The default behaviour keeps its cache policy.
#   cache-on  default behaviour -> jeffi-site-pages, /_next/image* -> jeffi-site-images, 502/503/504 -> /edge-errors/503.html
#   enforce   rate rules Block (`enforce common`: those and the managed common rule set, SizeRestrictions_BODY stays Count)
#   rollback  default behaviour -> CachingDisabled, /_next/image* removed, rate and common rules -> Count
#
# Usage: bash infra/deploy/aws/edge/site-cdn.sh plan|stage|cache-on|enforce [common]|rollback [--yes]
# Needs aws (CloudFront, WAFv2 in us-east-1, S3, Secrets Manager) and python3; stage also needs az (Key Vault write).
# Prints no secret. Re-running is safe: the stored secret and each rule's current mode are kept.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
BOOT=$HERE/../../k8s/bootstrap
DIST=E1M6ZFCWXAMF26
BUCKET=jeffi-edge-pages
BUCKET_DOMAIN=$BUCKET.s3.us-east-1.amazonaws.com
OAC_NAME=jeffi-edge-pages
SITE_POLICY=jeffi-site-pages
IMAGE_POLICY=jeffi-site-images
ACL=jeffi-site
FUNCTION=jeffi-site-viewer
FN_CODE=$HERE/../cloudfront-www-to-apex.js
SECRET_AWS=jeffi/production
SECRET_AZ=jeffi-production
MOBILE_AWS=jeffi/mobile/production
MOBILE_AZ=jeffi-mobile-production
KV=${AZ_KEY_VAULT:-jeffi-prod-kv}
KEY=EDGE_ORIGIN_SECRET
CMD=${1:-}; SUB=''; YES=false
for a in "${@:2}"; do case $a in --yes) YES=true ;; common) SUB=common ;; *) echo "unknown argument $a" >&2; exit 2 ;; esac; done
umask 077
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT; chmod 700 "$TMP"
PY=(python3 -I "$HERE/site-cdn-edit.py")

die() { echo "$*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }
need() { command -v "$1" >/dev/null || die "$1 not found"; }
confirm() {
  $YES && return 0
  [ -t 0 ] || die "not a terminal: pass --yes"
  read -r -p "$1 [y/N] " r; [ "$r" = y ] || die aborted
}
cf() { aws cloudfront "$@"; }
waf() { aws wafv2 --region us-east-1 "$@"; }

preflight() {
  need aws; need python3
  ACCT=$(aws sts get-caller-identity --query Account --output text) || die "aws login first"
}
get_dist() { cf get-distribution-config --id $DIST --output json > "$TMP/dist.json"; }
# <op> <in> <out> [args]: the edited DistributionConfig in <out>, the changes on stdout, the ETag in $TMP/etag.
edit_dist() { local op=$1 in=$2 out=$3; shift 3; "${PY[@]}" "$op" --in "$TMP/$in" --out "$TMP/$out" --etag "$TMP/etag" "$@"; }
apply_dist() {
  cf update-distribution --id $DIST --if-match "$(cat "$TMP/etag")" --distribution-config "file://$TMP/$1" \
    --query 'Distribution.{id:Id,status:Status}' --output table
  echo "Deploying to the edge (about 5 minutes): aws cloudfront wait distribution-deployed --id $DIST"
}
policy_id() { cf list-cache-policies --type custom --output json | "${PY[@]}" find cache-policy "$1"; }
oac_id() { cf list-origin-access-controls --output json | "${PY[@]}" find oac "$OAC_NAME"; }
acl_ref() { waf list-web-acls --scope CLOUDFRONT --output json | "${PY[@]}" find acl "$ACL"; }  # "<id> <arn>" or nothing

ensure_policy() { # <site|image> <name>: creates or updates it, prints the id
  local kind=$1 id etag
  "${PY[@]}" policy "$kind" > "$TMP/policy-$kind.json"
  id=$(policy_id "$2")
  if [ -z "$id" ]; then
    id=$(cf create-cache-policy --cache-policy-config "file://$TMP/policy-$kind.json" --query CachePolicy.Id --output text)
  else
    etag=$(cf get-cache-policy-config --id "$id" --query ETag --output text)
    cf update-cache-policy --id "$id" --if-match "$etag" --cache-policy-config "file://$TMP/policy-$kind.json" >/dev/null
  fi
  echo "$id"
}
ensure_oac() {
  local id; id=$(oac_id)
  [ -n "$id" ] || id=$(cf create-origin-access-control --query OriginAccessControl.Id --output text \
    --origin-access-control-config "Name=$OAC_NAME,Description=Site error pages,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3")
  echo "$id"
}
ensure_bucket() { # private, readable only by this distribution through OAC
  aws s3api head-bucket --bucket $BUCKET 2>/dev/null || aws s3api create-bucket --bucket $BUCKET --region us-east-1 >/dev/null
  aws s3api put-public-access-block --bucket $BUCKET \
    --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
  aws s3api put-bucket-ownership-controls --bucket $BUCKET --ownership-controls 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]'
  "${PY[@]}" s3policy "$ACCT" $BUCKET $DIST > "$TMP/s3policy.json"
  aws s3api put-bucket-policy --bucket $BUCKET --policy "file://$TMP/s3policy.json"
  aws s3 cp "$HERE/pages/503.html" "s3://$BUCKET/edge-errors/503.html" --only-show-errors \
    --content-type 'text/html; charset=utf-8' --cache-control 'public, max-age=300'
}
kv_json() { # <name> <file>: the Key Vault secret's value, written to the file
  az keyvault secret show --vault-name "$KV" --name "$1" --query value -o json \
    | python3 -I -c 'import json, sys; open(sys.argv[1], "w").write(json.load(sys.stdin) or "")' "$2"
}
read_secrets() {
  aws secretsmanager get-secret-value --region us-east-1 --secret-id $SECRET_AWS --query SecretString --output text > "$TMP/prod-aws.json"
  kv_json $SECRET_AZ "$TMP/prod-az.json"
  # The mobile distribution's secret (infra/deploy/k8s/bootstrap/mobile-cloudfront.sh); either copy may be missing.
  aws secretsmanager get-secret-value --region us-east-1 --secret-id $MOBILE_AWS --query SecretString --output text \
    > "$TMP/mobile-aws.json" 2>/dev/null || : > "$TMP/mobile-aws.json"
  kv_json $MOBILE_AZ "$TMP/mobile-az.json" 2>/dev/null || : > "$TMP/mobile-az.json"
}
merge_secret() {
  "${PY[@]}" secret --aws "$TMP/prod-aws.json" --az "$TMP/prod-az.json" --mobile-aws "$TMP/mobile-aws.json" \
    --mobile-az "$TMP/mobile-az.json" --out-aws "$TMP/out-aws.json" --out-az "$TMP/out-az.json" --value-out "$TMP/edge-secret"
}
ensure_secret() {
  local state
  need az; az account show >/dev/null 2>&1 || die "az login first"
  read_secrets
  state=$(merge_secret)
  echo "  $KEY: $state"
  case $state in *mobile-azure=same*) ;; *)
    echo "  warning: mobile-service (it reads $MOBILE_AZ on Azure) does not hold this value, so its storefront calls would be"
    echo "  refused under EDGE_ORIGIN_ENFORCE=1. Put the same value in $MOBILE_AWS and $MOBILE_AZ and restart it first." ;;
  esac
  case $state in *aws=kept*) ;; *) aws secretsmanager put-secret-value --region us-east-1 --secret-id $SECRET_AWS --secret-string "file://$TMP/out-aws.json" >/dev/null ;; esac
  case $state in *azure=kept*) ;; *) az keyvault secret set --vault-name "$KV" --name $SECRET_AZ --file "$TMP/out-az.json" --encoding utf-8 --output none ;; esac
  # The storefront pods read jeffi/store (jeffi-store in Key Vault), which store-secret.sh copies from these.
  bash "$BOOT/store-secret.sh"
  JEFFI_CLOUD=azure bash "$BOOT/store-secret.sh"
}
build_acl() { # <keep|enforce-rates|enforce-common|rollback>: the rules' modes on stdout, the API input in $TMP/acl-in.json
  local ref existing=none
  ref=$(acl_ref)
  if [ -n "$ref" ]; then
    waf get-web-acl --name $ACL --scope CLOUDFRONT --id "${ref%% *}" --output json > "$TMP/acl-cur.json"; existing=$TMP/acl-cur.json
  fi
  "${PY[@]}" acl --existing "$existing" --mode "$1" --out "$TMP/acl-in.json"
}
put_acl() { # prints the ARN
  if [ -z "$(acl_ref)" ]; then waf create-web-acl --cli-input-json "file://$TMP/acl-in.json" --query Summary.ARN --output text
  else waf update-web-acl --cli-input-json "file://$TMP/acl-in.json" >/dev/null; acl_ref | cut -d' ' -f2; fi
}

# The default behaviour's viewer-request function (the www redirect) also deletes the viewer's X-Forwarded-Host, which
# Traefik would pass on from CloudFront and the layout turns into canonical, hreflang and og URLs. It is updated in
# place when the distribution has one (its live code must be the www redirect), else created as $FUNCTION. Publishing
# goes live at once: a viewer function needs no distribution deploy. Nothing in the repo published it before.
fn_arn() { "${PY[@]}" function --in "$TMP/dist.json"; }
plan_function() {
  local arn name; arn=$(fn_arn); name=${arn##*/}
  if [ -z "$name" ]; then echo "  create CloudFront function $FUNCTION from cloudfront-www-to-apex.js, publish it, attach it as the default viewer-request"
  elif ! cf get-function --name "$name" --stage LIVE "$TMP/fn-live.js" >/dev/null 2>&1; then echo "  function $name: live code not readable here"
  elif cmp -s "$TMP/fn-live.js" "$FN_CODE"; then echo "  function $name: live code is current"
  else echo "  update function $name with cloudfront-www-to-apex.js and publish it (live now; adds the X-Forwarded-Host delete)"; fi
}
ensure_function() { # sets FN_ARN
  local arn name etag
  get_dist; arn=$(fn_arn); name=${arn##*/}; FN_ARN=$arn
  if [ -z "$name" ]; then
    name=$FUNCTION
    printf '{"Comment":"Site viewer request: www to apex, drops the viewer X-Forwarded-Host","Runtime":"cloudfront-js-2.0"}' > "$TMP/fn-config.json"
    etag=$(cf create-function --name "$name" --function-config "file://$TMP/fn-config.json" --function-code "fileb://$FN_CODE" --query ETag --output text)
  else
    cf get-function --name "$name" --stage LIVE "$TMP/fn-live.js" >/dev/null
    grep -q 'www.jeffistores.in' "$TMP/fn-live.js" || die "function $name sits on the default behaviour but is not the www redirect: add the X-Forwarded-Host delete to it by hand"
    if cmp -s "$TMP/fn-live.js" "$FN_CODE"; then echo "  function $name: live code is current"; return; fi
    cf describe-function --name "$name" --stage DEVELOPMENT --query FunctionSummary.FunctionConfig --output json > "$TMP/fn-config.json"
    etag=$(cf describe-function --name "$name" --stage DEVELOPMENT --query ETag --output text)
    etag=$(cf update-function --name "$name" --if-match "$etag" --function-config "file://$TMP/fn-config.json" --function-code "fileb://$FN_CODE" --query ETag --output text)
  fi
  FN_ARN=$(cf publish-function --name "$name" --if-match "$etag" --query FunctionSummary.FunctionMetadata.FunctionARN --output text)
  echo "  function $name published: $FN_ARN"
}

plan_stage() {
  local ref state arn fn
  say "stage would"
  plan_function
  if aws s3api head-bucket --bucket $BUCKET 2>/dev/null; then echo "  update bucket $BUCKET (policy, 503 page)"
  else echo "  create private bucket $BUCKET (public access blocked, OAC, policy for $DIST only), upload edge-errors/503.html"; fi
  for p in $SITE_POLICY $IMAGE_POLICY; do [ -n "$(policy_id $p)" ] && echo "  update cache policy $p" || echo "  create cache policy $p"; done
  if [ -n "$(oac_id)" ]; then echo "  keep origin access control $OAC_NAME"; else echo "  create origin access control $OAC_NAME"; fi
  if state=$(read_secrets 2>/dev/null && merge_secret 2>&1); then echo "  $KEY: $state (then store-secret.sh for both clouds)"
  else echo "  $KEY: cannot read both secrets here (aws login, az login): stage generates it if neither cloud has one"; fi
  ref=$(acl_ref); arn="arn:aws:wafv2:us-east-1:$ACCT:global/webacl/$ACL/${ref%% *}"
  echo "  web ACL $ACL ($([ -n "$ref" ] && echo update || echo create)), rule modes:"
  build_acl keep
  echo "  distribution $DIST:"
  fn=$(fn_arn)
  edit_dist stage dist.json stage.json --oac-id "<$OAC_NAME>" --bucket-domain $BUCKET_DOMAIN --acl-arn "$arn" --function-arn "${fn:-<$FUNCTION>}" --wrap yes
}
plan_cache_on() {
  say "cache-on would (after stage)"
  edit_dist cache-on stage.json cache-on.json --site-policy "<$SITE_POLICY>" --image-policy "<$IMAGE_POLICY>"
}
plan_all() {
  say "distribution $DIST now"
  get_dist; "${PY[@]}" describe --in "$TMP/dist.json"
  plan_stage; plan_cache_on
  say "enforce / rollback"
  echo "  enforce: rate rules (rate-auth, rate-api, rate-all) -> Block with the 429 pages; 'enforce common' adds aws-common-rules"
  echo "  rollback: default behaviour -> CachingDisabled, /_next/image* removed, rate and common rules -> Count"
}

do_stage() {
  local site img oac arn
  say "origin secret"; ensure_secret
  say "S3 error pages"; ensure_bucket; oac=$(ensure_oac)
  say "cache policies"; site=$(ensure_policy site $SITE_POLICY); img=$(ensure_policy image $IMAGE_POLICY); echo "  $SITE_POLICY $site, $IMAGE_POLICY $img"
  say "web ACL"; build_acl keep; arn=$(put_acl); echo "  $arn"
  say "viewer function"; ensure_function
  say "distribution"; get_dist
  edit_dist stage dist.json new.json --secret-file "$TMP/edge-secret" --oac-id "$oac" --bucket-domain $BUCKET_DOMAIN --acl-arn "$arn" --function-arn "$FN_ARN"
  apply_dist new.json
  cat <<EOF

Next: restart the flagship storefront, admin and business pods so they read $KEY (the limiter then keys on
the real viewer address), then check the WAF counts for a few days before 'enforce'.
EOF
}
do_cache_on() {
  local site img
  site=$(policy_id $SITE_POLICY); img=$(policy_id $IMAGE_POLICY)
  [ -n "$site" ] && [ -n "$img" ] || die "run stage first (the cache policies do not exist)"
  get_dist; edit_dist cache-on dist.json new.json --site-policy "$site" --image-policy "$img"
}
do_enforce() {
  [ -n "$(acl_ref)" ] || die "run stage first (no web ACL)"
  build_acl "enforce-${SUB:-rates}"
}
do_rollback() {
  get_dist; edit_dist rollback dist.json new.json
  [ -z "$(acl_ref)" ] || build_acl rollback
}

case "$CMD" in
plan) preflight; plan_all ;;
stage) preflight; plan_all; confirm "Apply stage (writes secrets in both clouds, S3, WAF, CloudFront)?"; do_stage ;;
cache-on)
  preflight; do_cache_on; confirm "Turn on edge caching?"; apply_dist new.json ;;
enforce)
  preflight; do_enforce; confirm "Block over-limit clients (Count -> Block)?"; put_acl >/dev/null; echo "applied" ;;
rollback)
  preflight; do_rollback; confirm "Roll back caching and put the WAF rules in Count?"
  apply_dist new.json
  [ ! -s "$TMP/acl-in.json" ] || { put_acl >/dev/null; echo "WAF rules in Count (managed baseline rules stay as they are)"; } ;;
*) echo "usage: $0 plan|stage|cache-on|enforce [common]|rollback [--yes]"; exit 2 ;;
esac

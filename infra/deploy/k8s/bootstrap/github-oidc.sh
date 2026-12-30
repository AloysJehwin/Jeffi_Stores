#!/bin/bash
# One-time: let this repo's GitHub Actions assume IAM roles over OIDC (no long-lived keys), each with only what
# its ci.yml job needs:
#   jeffi-github-build   the images job, on the RELEASE_REFS only (PR builds never assume it): push the nine images
#                        to ECR, read jeffi/production/build (just the NEXT_PUBLIC_* build args; build-secret.sh fills
#                        it first). It cannot read jeffi/production or reach the cluster or the database.
#   jeffi-github-deploy  only jobs in the `production` (approval) and `production-release` (the stages after it)
#                        environments: read jeffi/production (the RDS
#                        master password for 05-table-owner.sh), SSM tunnels to the core and through it to RDS,
#                        log in to RDS as app_user (schema diff, migrations), invalidate CloudFront, and run one
#                        SSM command on the core to release the Razer LLM service (razer-release.sh).
# Idempotent; --dry-run prints the policies and what build-secret.sh would write. Then set the secrets it prints.
# Usage: bash infra/deploy/k8s/bootstrap/github-oidc.sh [--dry-run]
source "$(dirname "$0")/../db/lib.sh"
GH_REPO=${GH_REPO:-AloysJehwin/Jeffi_Stores}
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
PROVIDER=arn:aws:iam::$ACCOUNT:oidc-provider/token.actions.githubusercontent.com
CORE_ID=$(aws ec2 describe-addresses --public-ips "$CORE_IP" --query 'Addresses[0].InstanceId' --output text)
DB_RESOURCE=$(aws rds describe-db-instances --db-instance-identifier "$RDS_INSTANCE" --query 'DBInstances[0].DbiResourceId' --output text)

trust() { # <subject suffix>..., e.g. environment:production
  local subs; subs=$(printf ',"repo:%s:%s"' $(for x in "$@"; do echo "$GH_REPO $x"; done)); subs=${subs#,}
  cat <<JSON
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Federated":"$PROVIDER"},
 "Action":"sts:AssumeRoleWithWebIdentity",
 "Condition":{"StringEquals":{"token.actions.githubusercontent.com:aud":"sts.amazonaws.com"},
  "StringLike":{"token.actions.githubusercontent.com:sub":[$subs]}}}]}
JSON
}
repos() { for r in controller storefront admin business messaging document public-api mobile showcase; do printf '"arn:aws:ecr:%s:%s:repository/jeffi-stores-%s-service",' "$AWS_REGION" "$ACCOUNT" "$r"; done; }
SECRETS=arn:aws:secretsmanager:$AWS_REGION:$ACCOUNT:secret
# Only a release builds images (push to main, or a dispatch with deploy=true), or a hotfix (a push to production,
# hotfix.yml), and only from the branches the production and production-release environments allow: keep this equal
# to their deployment branch policy.
RELEASE_REFS=(main release/k8s-local production)

BUILD_TRUST=$(trust "${RELEASE_REFS[@]/#/ref:refs/heads/}")
BUILD_POLICY=$(cat <<JSON
{"Version":"2012-10-17","Statement":[
 {"Sid":"EcrLogin","Effect":"Allow","Action":"ecr:GetAuthorizationToken","Resource":"*"},
 {"Sid":"EcrPush","Effect":"Allow","Action":["ecr:DescribeRepositories","ecr:CreateRepository","ecr:DescribeImages","ecr:BatchGetImage",
   "ecr:BatchCheckLayerAvailability","ecr:InitiateLayerUpload","ecr:UploadLayerPart","ecr:CompleteLayerUpload","ecr:PutImage"],
  "Resource":[$(repos)"arn:aws:ecr:$AWS_REGION:$ACCOUNT:repository/jeffi-stores-*"]},
 {"Sid":"ReadBuildArgs","Effect":"Allow","Action":"secretsmanager:GetSecretValue","Resource":"$SECRETS:jeffi/production/build-??????"}
]}
JSON
)
DEPLOY_TRUST=$(trust "environment:production" "environment:production-release")
# OwnSessions: SSM names a session <role session name>-<id>, and CI assumes this role as GitHubActions
# (.github/actions/release-setup), so the role may close its own tunnels and no one else's.
# ReadProductionSecret also covers jeffi/production/build (build-secret.sh --check in Deploy · AWS · prepare).
DEPLOY_POLICY=$(cat <<JSON
{"Version":"2012-10-17","Statement":[
 {"Sid":"ReadProductionSecret","Effect":"Allow","Action":"secretsmanager:GetSecretValue","Resource":"$SECRETS:jeffi/production*"},
 {"Sid":"SyncStoreSecret","Effect":"Allow","Action":["secretsmanager:DescribeSecret","secretsmanager:GetSecretValue","secretsmanager:PutSecretValue"],"Resource":"$SECRETS:jeffi/store-??????"},
 {"Sid":"FindCore","Effect":"Allow","Action":"ec2:DescribeAddresses","Resource":"*"},
 {"Sid":"DbLogin","Effect":"Allow","Action":"rds-db:connect","Resource":"arn:aws:rds-db:$AWS_REGION:$ACCOUNT:dbuser:$DB_RESOURCE/app_user"},
 {"Sid":"TunnelToCore","Effect":"Allow","Action":"ssm:StartSession",
  "Resource":["arn:aws:ec2:$AWS_REGION:$ACCOUNT:instance/$CORE_ID","arn:aws:ssm:$AWS_REGION::document/AWS-StartPortForwardingSession",
   "arn:aws:ssm:$AWS_REGION::document/AWS-StartPortForwardingSessionToRemoteHost"]},
 {"Sid":"OwnSessions","Effect":"Allow","Action":["ssm:TerminateSession","ssm:ResumeSession"],"Resource":"arn:aws:ssm:$AWS_REGION:$ACCOUNT:session/GitHubActions-*"},
 {"Sid":"RazerRelease","Effect":"Allow","Action":"ssm:SendCommand",
  "Resource":["arn:aws:ec2:$AWS_REGION:$ACCOUNT:instance/$CORE_ID","arn:aws:ssm:$AWS_REGION::document/AWS-RunShellScript"]},
 {"Sid":"RazerReleaseOutput","Effect":"Allow","Action":"ssm:GetCommandInvocation","Resource":"*"},
 {"Sid":"Cdn","Effect":"Allow","Action":["cloudfront:CreateInvalidation","cloudfront:GetInvalidation"],"Resource":"arn:aws:cloudfront::$ACCOUNT:distribution/*"}
]}
JSON
)

say "GitHub OIDC roles in account $ACCOUNT (core $CORE_ID, database $DB_RESOURCE)"
if $DRY_RUN; then
  for r in BUILD DEPLOY; do t=${r}_TRUST p=${r}_POLICY; echo "$r trust policy:"; echo "${!t}"; echo "$r permissions:"; echo "${!p}"; done
  bash "$(dirname "$0")/build-secret.sh" --dry-run
  exit 0
fi
aws iam get-open-id-connect-provider --open-id-connect-provider-arn "$PROVIDER" >/dev/null 2>&1 ||
  aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com --client-id-list sts.amazonaws.com \
    --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1 1c58a3a8518e8759bf075b76b750d4f2df264fcd >/dev/null
role() { # <name> <trust> <policy>; prints the ARN
  if aws iam get-role --role-name "$1" >/dev/null 2>&1; then
    aws iam update-assume-role-policy --role-name "$1" --policy-document "$2"
  else
    aws iam create-role --role-name "$1" --assume-role-policy-document "$2" --max-session-duration 7200 \
      --description "GitHub Actions ($GH_REPO ci.yml)" >/dev/null
  fi
  aws iam put-role-policy --role-name "$1" --policy-name JeffiRelease --policy-document "$3"
  aws iam get-role --role-name "$1" --query Role.Arn --output text
}
bash "$(dirname "$0")/build-secret.sh" # before the build role is narrowed to it
BUILD_ARN=$(role jeffi-github-build "$BUILD_TRUST" "$BUILD_POLICY")
DEPLOY_ARN=$(role jeffi-github-deploy "$DEPLOY_TRUST" "$DEPLOY_POLICY")
echo "build role:  $BUILD_ARN"
echo "deploy role: $DEPLOY_ARN"
echo "next: gh secret set AWS_BUILD_ROLE_ARN --body '$BUILD_ARN'"
echo "      gh secret set AWS_ROLE_ARN --body '$DEPLOY_ARN'"
echo "      base64 < ~/.kube/jeffi-k3s.yaml | gh secret set KUBECONFIG_B64"

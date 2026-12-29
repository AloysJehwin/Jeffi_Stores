#!/bin/bash
# The controller's Google Cloud bill reader (controller-service/src/lib/costs/gcp.ts), Google side:
#   workload identity pool jeffi-pods + OIDC provider jeffi-oidc   trust the controller's service account token (issuer oidc.jeffistores.in), no keys
#   service account jeffi-cost-reader                              BigQuery jobs on the project + read on the billing export dataset only
# The billing export itself (Billing > Billing export > BigQuery export, standard usage cost) is turned on in the console.
# COSTS_GCP_PROJECT defaults to the gcloud project; COSTS_GCP_BILLING_DATASET is `project.dataset` of the export.
# Dry run by default (prints what it would do); --apply creates or updates. Idempotent.
# Usage: COSTS_GCP_BILLING_DATASET=proj.dataset bash infra/deploy/gcp/costs.sh [--apply]
set -euo pipefail
ISSUER=${OIDC_ISSUER_URL:-https://oidc.jeffistores.in}
SA_SUBJECT=${CONTROLLER_SA:-system:serviceaccount:jeffi:jeffi-stores-controller-service}
POOL=jeffi-pods
PROVIDER=jeffi-oidc
SA_NAME=jeffi-cost-reader
APPLY=false
for a in "$@"; do case $a in --apply) APPLY=true ;; *) echo "unknown argument $a" >&2; exit 2 ;; esac; done
PROJECT=${COSTS_GCP_PROJECT:-$(gcloud config get-value project 2>/dev/null)}
[ -n "$PROJECT" ] || { echo "no project: set COSTS_GCP_PROJECT or gcloud config set project" >&2; exit 1; }
DATASET=${COSTS_GCP_BILLING_DATASET:-}
[ -n "$DATASET" ] || { echo "set COSTS_GCP_BILLING_DATASET=<project>.<dataset> (the billing export dataset)" >&2; exit 1; }
[[ $DATASET =~ ^[a-z0-9-]+\.[A-Za-z0-9_]+$ ]] || { echo "COSTS_GCP_BILLING_DATASET must look like project.dataset" >&2; exit 1; }
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
SA=$SA_NAME@$PROJECT.iam.gserviceaccount.com
MEMBER="principal://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/subject/$SA_SUBJECT"
AUDIENCE="//iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
CONDITION="assertion.sub == '$SA_SUBJECT'"

echo "== cost reader in project $PROJECT ($NUMBER), export dataset $DATASET"
if ! $APPLY; then
  echo "-- enable APIs: iamcredentials, sts, bigquery"
  echo "-- workload identity pool $POOL, OIDC provider $PROVIDER (issuer $ISSUER, audience sts.amazonaws.com, condition $CONDITION)"
  echo "-- service account $SA: roles/bigquery.jobUser on $PROJECT, roles/bigquery.dataViewer on $DATASET"
  echo "-- $MEMBER: roles/iam.workloadIdentityUser on $SA"
  echo "Dry run: nothing created (--apply)."; exit 0
fi

gcloud services enable iamcredentials.googleapis.com sts.googleapis.com bigquery.googleapis.com --project "$PROJECT"

if gcloud iam workload-identity-pools describe $POOL --location=global --project "$PROJECT" >/dev/null 2>&1; then
  echo "pool: already exists"
else
  gcloud iam workload-identity-pools create $POOL --location=global --project "$PROJECT" --display-name="Jeffi pods"
  echo "pool: created"
fi

PROVIDER_ARGS=(--location=global --project "$PROJECT" --workload-identity-pool=$POOL --issuer-uri="$ISSUER" --allowed-audiences=sts.amazonaws.com
  --attribute-mapping=google.subject=assertion.sub --attribute-condition="$CONDITION")
if gcloud iam workload-identity-pools providers describe $PROVIDER --location=global --workload-identity-pool=$POOL --project "$PROJECT" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers update-oidc $PROVIDER "${PROVIDER_ARGS[@]}"
  echo "provider: updated"
else
  gcloud iam workload-identity-pools providers create-oidc $PROVIDER "${PROVIDER_ARGS[@]}" --display-name="Jeffi OIDC"
  echo "provider: created"
fi

if gcloud iam service-accounts describe "$SA" --project "$PROJECT" >/dev/null 2>&1; then
  echo "service account: already exists"
else
  gcloud iam service-accounts create $SA_NAME --project "$PROJECT" --display-name="Controller bill reader" \
    --description="Controller bill reader: BigQuery billing export read only"
  echo "service account: created"
fi

gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$SA" --role=roles/bigquery.jobUser --condition=None --quiet >/dev/null
echo "jobUser: granted on $PROJECT"
gcloud projects add-iam-policy-binding "${DATASET%%.*}" --member="serviceAccount:$SA" --role=roles/bigquery.dataViewer \
  --condition="expression=resource.name.startsWith('projects/${DATASET%%.*}/datasets/${DATASET#*.}'),title=billing-export-only" --quiet >/dev/null
echo "dataViewer: granted on $DATASET"
gcloud iam service-accounts add-iam-policy-binding "$SA" --project "$PROJECT" --member="$MEMBER" --role=roles/iam.workloadIdentityUser --quiet >/dev/null
echo "workloadIdentityUser: granted"

echo
echo "Settings for the controller (infra/scripts/team-access-secret.sh COSTS_GCP_...=...):"
echo "  COSTS_GCP_BILLING_TABLE=$DATASET.gcp_billing_export_v1_<ACCOUNT>   (the export table's real name)"
echo "  COSTS_GCP_WIF_AUDIENCE=$AUDIENCE"
echo "  COSTS_GCP_SERVICE_ACCOUNT=$SA"
echo "  COSTS_GCP_JOB_PROJECT=$PROJECT   (optional; defaults to the table's project)"
echo
echo "Reminder: turn on the billing export in the console (Billing > Billing export > BigQuery export, standard usage cost), pointing at $DATASET."

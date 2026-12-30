# Shared by the hotfix scripts (sourced, never run): the apps a hotfix can target, their Deployments, the local
# checks, and HOTFIX.yml, the target a hotfix branch carries (infra/docs/HOTFIX.md). Bash 3.2 safe (a Mac's /bin/bash).
# shellcheck shell=bash disable=SC2034 # the variables are read by the scripts that source it
HOTFIX_APPS="controller storefront admin business messaging documents public-api mobile showcase voice ai-gateway"
# Each store runs its own {slug}-<app>-service of these (tenant-workload.ts); the rest are platform-only.
HOTFIX_STORE_APPS="storefront admin business messaging documents"
HOTFIX_FILE=HOTFIX.yml
HOTFIX_REGISTRY=708835965056.dkr.ecr.us-east-1.amazonaws.com
# What goes into an image, so what a hotfix can make live: db/lib.sh image_sha's paths, less HOTFIX.yml.
HOTFIX_LIVE_PATHS=(. ':(exclude)infra/docs' ':(exclude)infra/deploy/k8s' ':(exclude,glob)**/tests/**' ':(exclude,glob)**/integration-tests/**'
  ':(exclude)graphify-out' ':(exclude).github' ':(exclude,glob)*.md' ":(exclude)$HOTFIX_FILE")
HOTFIX_SYNC_SUBJECT='chore(production): sync to release'
HOTFIX_TITLE_RE='^(feat|fix|perf|refactor|revert|docs|test|ci|build|chore)(\([a-z0-9._/,+ -]+\))?!?: .+'

hf_is_app() { [[ " $HOTFIX_APPS " == *" $1 "* ]]; }
hf_is_store_app() { [[ " $HOTFIX_STORE_APPS " == *" $1 "* ]]; }
# The platform Deployment, which is also the ECR repository.
hf_deploy() { if [ "$1" = documents ]; then echo jeffi-stores-document-service; else echo "jeffi-stores-$1-service"; fi; }
hf_store_deploy() { if [ "$2" = documents ]; then echo "$1-document-service"; else echo "$1-$2-service"; fi; } # <slug> <app>
hf_container() { if [ "$1" = ai-gateway ]; then echo gateway; else echo app; fi; }
hf_folder() { case $1 in documents) echo document-service ;; ai-gateway) echo ai-gateway-service ;; *) echo "$1-service" ;; esac; }

# hotfix/<app>/<slug>, or GitHub's revert branch of one (revert-<pr>-hotfix/<app>/<slug>): prints the app.
hf_branch_app() {
  local re='^(revert-[0-9]+-)?hotfix/([a-z-]+)/[a-z0-9][a-z0-9-]{2,48}$'
  [[ $1 =~ $re ]] && hf_is_app "${BASH_REMATCH[2]}" && echo "${BASH_REMATCH[2]}"
}

# HOTFIX.yml on stdin (flat `key: value` lines, `#` comments) into HF_APP HF_CLUSTER HF_FLAGSHIP HF_STORES HF_DB HF_REASON.
hf_read() {
  local line key val re='^([a-z_]+):[[:space:]]*(.*)$'
  HF_APP='' HF_CLUSTER='' HF_FLAGSHIP='' HF_STORES='' HF_DB='' HF_REASON='' HF_UNKNOWN=''
  while IFS= read -r line || [ -n "$line" ]; do
    [[ $line =~ ^[[:space:]]*(#.*)?$ ]] && continue
    if [[ $line =~ $re ]]; then
      key=${BASH_REMATCH[1]}
      val=$(sed -E 's/[[:space:]]+#.*$//; s/[[:space:]]+$//; s/^"(.*)"$/\1/' <<<"${BASH_REMATCH[2]}")
      case $key in
        app) HF_APP=$val ;; cluster) HF_CLUSTER=$val ;; flagship) HF_FLAGSHIP=$val ;;
        stores) HF_STORES=$val ;; db) HF_DB=$val ;; reason) HF_REASON=$val ;;
        *) HF_UNKNOWN="$HF_UNKNOWN $key" ;;
      esac
    else
      HF_UNKNOWN="$HF_UNKNOWN '$line'"
    fi
  done
}

# Each problem with the HF_* values on stderr; non-zero when any. <app> is the branch's, when there is one.
hf_check() {
  local bad=0 want=${1:-} s
  hf_err() { echo "${GITHUB_ACTIONS:+::error::}$HOTFIX_FILE: $*" >&2; bad=1; }
  [ -z "$HF_UNKNOWN" ] || hf_err "not a known key:$HF_UNKNOWN (keys: app cluster flagship stores db reason)"
  hf_is_app "$HF_APP" || hf_err "app '$HF_APP' is not one of: $HOTFIX_APPS"
  [ -z "$want" ] || [ "$HF_APP" = "$want" ] || hf_err "app is '$HF_APP' but the branch is for '$want'"
  case $HF_CLUSTER in
    azure) ;;
    aws) [ "${FLAGSHIP_CLOUD:-}" != azure ] || hf_err "cluster aws: the AWS platform is retired (FLAGSHIP_CLOUD=azure)" ;;
    *) hf_err "cluster '$HF_CLUSTER': azure or aws" ;;
  esac
  case $HF_FLAGSHIP in true|false) ;; *) hf_err "flagship '$HF_FLAGSHIP': true or false" ;; esac
  case $HF_STORES in
    none) ;;
    '') hf_err "stores is empty: none, all, or store slugs (a,b)" ;;
    *)
      hf_is_store_app "$HF_APP" || hf_err "stores: $HF_APP runs on the platform only (store apps: $HOTFIX_STORE_APPS)"
      [ "$HF_STORES" = all ] || for s in ${HF_STORES//,/ }; do
        [[ $s =~ ^[a-z0-9][a-z0-9-]*$ ]] || hf_err "stores: '$s' is not a store slug"
      done ;;
  esac
  [ "$HF_FLAGSHIP" != false ] || [ "$HF_STORES" != none ] || hf_err "flagship: false and stores: none roll nothing"
  case $HF_DB in none|flagship|tenants|both) ;; *) hf_err "db '$HF_DB': none, flagship, tenants or both" ;; esac
  [ -n "$HF_REASON" ] || hf_err "reason is empty"
  return $bad
}

# HOTFIX.yml for <app> <cluster> <flagship> <stores> <db> <reason>.
hf_write() {
  cat <<EOF
# This hotfix's target (infra/docs/HOTFIX.md). The pipeline reads it from the merged commit; it never reaches main.
app: $1 # the branch's: $HOTFIX_APPS
cluster: $2 # azure or aws (aws is refused while FLAGSHIP_CLOUD=azure)
flagship: $3 # true: the platform's $(hf_deploy "$1")
stores: $4 # none, all, or store slugs (a,b): their {slug}-<app>-service; store apps only ($HOTFIX_STORE_APPS)
db: $5 # none; flagship, tenants or both run infra/deploy/k8s/db/release-db.sh (schema, then migrations) before the rollout
reason: $6
EOF
}

# The local checks for <app>, one command a line: what ci.yml runs for it, short of the Next build and browser
# specs (CI builds the image). [store-core] adds store-core's own when the change reaches it.
hf_sanity() {
  local a=$1
  case $a in
    controller) echo "npx next lint controller-service --dir src" ;;
    storefront|admin|business|showcase) echo "npx next lint $a-service" ;;
    messaging|documents|public-api|mobile) echo "npx eslint --no-eslintrc -c infra/.eslintrc.services.cjs --ext .ts $(hf_folder "$a")/src" ;;
    ai-gateway) echo "npx eslint --no-eslintrc -c infra/.eslintrc.services.cjs --ext .ts ai-gateway-service/gateway/src ai-gateway-service/sdk" ;;
  esac
  case $a in
    controller|storefront|admin|business|showcase) echo "npx tsc --noEmit -p $a-service/tsconfig.typecheck.json" ;;
    messaging|documents|public-api|mobile) echo "npm --prefix $(hf_folder "$a") run typecheck" ;;
    ai-gateway) echo "npm --prefix ai-gateway-service run typecheck" ;;
    voice) echo "python3 -m compileall -q voice-service" ;;
  esac
}
hf_commands() {
  local a=$1
  echo "npm run check:conventions -- --base origin/production"
  hf_sanity "$a"
  case $a in
    controller|storefront|admin|business|showcase) echo "npx vitest run --config infra/vitest.config.ts --project $a --passWithNoTests" ;;
    messaging|documents|public-api|mobile) echo "npm --prefix $(hf_folder "$a") test" ;;
    ai-gateway) echo "npm --prefix ai-gateway-service test" ;;
    voice) echo "python3 -m pytest voice-service" ;;
  esac
  case $a in controller|storefront|admin)
    echo "npx vitest run --config infra/vitest.integration.config.ts --project $a --passWithNoTests"
    echo "npm run test:db -- --project $a --passWithNoTests" ;;
  esac
  case $a in messaging|documents|public-api|mobile) echo "npm run check:service-routes" ;; esac
  case $a in controller|storefront|admin|business|showcase) echo "npm run check:component-tests"; echo "npm run check:route-tests" ;; esac
  if [ "${2:-}" = store-core ]; then
    echo "npx tsc --noEmit -p infra/shared/store-core/tsconfig.typecheck.json"
    echo "npx vitest run --config infra/vitest.config.ts --project store-core --passWithNoTests"
    echo "npx vitest run --config infra/vitest.integration.config.ts --project store-core --passWithNoTests"
  fi
}
# store-core when the change since <base> reaches infra/shared/store-core.
hf_core() { [ -z "$(git diff --name-only "$(git merge-base "$1" HEAD)" HEAD -- infra/shared/store-core)" ] || echo store-core; }

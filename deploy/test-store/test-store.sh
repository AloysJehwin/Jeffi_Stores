#!/bin/bash
# The test store's one command on the Razer box (README.md). setup.sh installs it root-owned as
# /usr/local/sbin/test-store beside compose.yml and identity.mjs: a release changes none of the three.
#   test-store release <commit>     build that commit's services here and move the store to it
#   test-store status | mail | stop | start
#   test-store job <id>             run one scheduled job now (ids: packages/store-core/src/lib/shared/cron-jobs.ts)
#   test-store documents <issuer>   the token issuer's public documents; `cloud` takes cloud.sh's names on stdin
# The pipeline's SSH key is bound to `test-store --ssh`, which accepts a release or status and nothing else.
set -euo pipefail
ETC=/etc/jeffi/test-store
LIB=/usr/local/lib/jeffi-test-store
DATA=/data/jeffi-test
SOURCE=https://codeload.github.com/AloysJehwin/Jeffi_Stores/tar.gz
SELF=/usr/local/sbin/test-store

if [ "${1:-}" = --ssh ]; then
  read -r -a a <<<"${SSH_ORIGINAL_COMMAND:-}"
  case "${a[0]:-} ${#a[@]}" in
    'release 2') [[ ${a[1]} =~ ^[0-9a-f]{40}$ ]] && exec sudo -n $SELF release "${a[1]}" ;;
    'status 1') exec sudo -n $SELF status ;;
  esac
  echo "only: release <40-character commit> | status" >&2; exit 2
fi
[ "$(id -u)" = 0 ] || exec sudo -n $SELF "$@"

# SLUG, ROOT_DOMAIN, SCHEME (setup.sh)
set -a; . $ETC/config; OUT=$DATA/out; SHA=$(cat $DATA/current 2>/dev/null || echo none); set +a
say() { printf '\n== %s\n' "$*"; }
dc() { docker compose -f $LIB/compose.yml "$@"; }
tool() { dc run --rm -T tools "$@"; }

# The store's containers and its builds reach the internet and each other, never this box's own services, the home
# network or the tailnet. Also run at boot (jeffi-test-fence.service).
fence() {
  local br net
  for br in jts0 docker0; do
    for net in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16; do
      iptables -C DOCKER-USER -i $br ! -o $br -d $net -j DROP >/dev/null 2>&1 || iptables -I DOCKER-USER -i $br ! -o $br -d $net -j DROP
    done
    iptables -C INPUT -i $br -m conntrack --ctstate NEW -j DROP >/dev/null 2>&1 || iptables -I INPUT -i $br -m conntrack --ctstate NEW -j DROP
  done
}

# One at a time, in a builder with a memory ceiling: live's OCR and picture services share this box.
build() {
  local name=$1; shift
  docker image inspect "jeffi-test/$name:$SHA" >/dev/null 2>&1 && { echo "$name: already built"; return; }
  echo "$name: building"
  local log; log=$(mktemp)
  if ! docker buildx build --builder jeffi-test --load --provenance=false -t "jeffi-test/$name:$SHA" "$@" "$src" >"$log" 2>&1; then
    tail -60 "$log" >&2; rm -f "$log"; echo "$name did not build" >&2; exit 1
  fi
  rm -f "$log"
}

release() {
  [[ "${1:-}" =~ ^[0-9a-f]{40}$ ]] || { echo "usage: test-store release <40-character commit>" >&2; exit 2; }
  exec 9>/run/lock/test-store; flock -n 9 || { echo "a release is already running" >&2; exit 1; }
  [ -s $ETC/cloud.env ] || { echo "no cloud names yet: run deploy/test-store/cloud.sh --apply from a Mac" >&2; exit 1; }
  local before=$SHA t0=$SECONDS; export SHA=$1
  [ "$(df --output=avail -BG $DATA | tail -1 | tr -dc 0-9)" -ge 30 ] || { echo "less than 30 GB free on $DATA" >&2; exit 1; }
  fence

  say "Source at ${SHA:0:12}"
  src=$DATA/src; rm -rf $src; mkdir -p $src
  curl -fsSL --retry 5 --retry-delay 10 --retry-all-errors --max-time 300 -o $DATA/src.tgz "$SOURCE/$SHA"
  tar -xzf $DATA/src.tgz -C $src --strip-components=1 --no-same-owner; rm -f $DATA/src.tgz
  local f
  for f in compose.yml identity.mjs; do cmp -s $src/deploy/test-store/$f $LIB/$f || echo "note: $f differs from the installed one; run setup.sh again to take it"; done
  cmp -s $src/deploy/test-store/test-store.sh $SELF || echo "note: test-store.sh differs from the installed one; run setup.sh again to take it"

  say "Images"
  named() { sed -n "s/^$1=//p" $ETC/cloud.env; }
  local next=(-f "$src/deploy/next-app.Dockerfile" --build-arg NEXT_BUILD_HEAP_MB=8192 --build-arg SKIP_DB_CHECK=true --build-arg JWT_SECRET=build-only
    --build-arg DATABASE_URL=postgresql://build:build@localhost:5432/build --build-arg "NEXT_PUBLIC_GIT_SHA=$SHA"
    --build-arg "NEXT_PUBLIC_APP_VERSION=$(jq -r .version $src/package.json)" --build-arg NEXT_PUBLIC_ENABLE_RAZORPAY=true --build-arg NEXT_PUBLIC_ENABLE_GST=true
    --build-arg "NEXT_PUBLIC_BASE_URL=$SCHEME://$SLUG.$ROOT_DOMAIN" --build-arg "NEXT_PUBLIC_APP_URL=$SCHEME://$SLUG.$ROOT_DOMAIN"
    --build-arg "PLATFORM_ROOT_DOMAIN=$ROOT_DOMAIN" --build-arg "CLOUDFRONT_URL=$(named CDN_URL)"
    --build-arg "S3_BUCKET_NAME=$(named MEDIA_BUCKET)" --build-arg "VAULT_S3_BUCKET=$(named PRIVATE_BUCKET)")
  build tools -f $src/deploy/test-store/tools.Dockerfile
  build messaging -f $src/deploy/services.Dockerfile --target messaging
  build documents -f $src/deploy/services.Dockerfile --target documents
  for f in controller storefront admin business; do build $f "${next[@]}" --build-arg "APP=$f-service"; done

  say "Settings"
  mkdir -p $OUT; chmod 700 $OUT
  for f in store-db redis controller storefront admin business messaging documents; do [ -e $OUT/$f.env ] || install -m 600 /dev/null $OUT/$f.env; done
  dc up -d --wait --wait-timeout 120 tokens
  tool npx tsx deploy/test-store/settings.ts

  say "Databases"
  dc up -d --wait --wait-timeout 180 platform-db store-db redis mail
  tool bash deploy/test-store/db.sh
  tool npx tsx deploy/test-store/store.ts

  # The controller first, then the store's own database through it, then the store: live's release order.
  say "Controller"
  dc up -d --wait --wait-timeout 300 controller
  fanout tenant_schema_fanout /api/internal/migrations/fanout
  fanout tenant_migration_files /api/internal/migrations/files-fanout

  say "Store"
  dc up -d --wait --wait-timeout 420 messaging documents storefront admin business edge
  smoke
  echo "$SHA" > $DATA/current
  docker images --format '{{.Repository}}:{{.Tag}}' 'jeffi-test/*' | grep -v -e ":$SHA$" -e ":$before$" | xargs -r docker rmi >/dev/null 2>&1 || true
  docker buildx prune --builder jeffi-test -f --max-used-space 40gb >/dev/null 2>&1 || true
  rm -rf $src
  say "The test store runs ${SHA:0:12} ($(((SECONDS - t0) / 60)) min)"
  [ "$before" = none ] || [ "$before" = "$SHA" ] || echo "Back to the one before: test-store release $before"
}

# A cron-style call from inside the controller, with the secret its own boot loader reads.
call() {
  dc exec -T -e SPAWN_APP=1 -e APP_ENTRY=deploy/k8s-cron.mjs -e APP_CWD=. -e "APP_ARGS=$1 POST $2" -e "CRON_BODY=$3" -e "CRON_HOST=$ROOT_DOMAIN" \
    -e CRON_TARGET=http://127.0.0.1:3000 -e CRON_VERBOSE=1 -e CRON_TIMEOUT_MS=1500000 controller node deploy/load-secrets.mjs
}
fanout() { echo "$1"; call "$1" "$2" "{\"gitSha\":\"$SHA\",\"slug\":\"$SLUG\"}"; }

# Each page as a visitor gets it, through the edge, and the commit each app says it runs.
smoke() {
  say "Smoke test"
  local bad=0 host path want code
  while read -r host path want; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 --retry 3 --retry-all-errors -H "Host: $host.$ROOT_DOMAIN" "http://127.0.0.1:13000$path" || true)
    [[ $code =~ ^($want)$ ]] && echo "ok   $code $host$path" || { echo "FAIL $code $host$path (want $want)"; bad=1; }
  done <<EOF
$SLUG / 200
$SLUG /products 200
$SLUG /api/health 200
admin-$SLUG /login 200
admin-$SLUG /admin 200|30[2378]
$SLUG.business / 200|30[2378]
vault-$SLUG / 200|30[2378]
forms-$SLUG / 200|30[2378]|404
EOF
  for host in "$SLUG" "admin-$SLUG"; do
    curl -s --max-time 30 -H "Host: $host.$ROOT_DOMAIN" http://127.0.0.1:13000/api/health | grep -q "$SHA" && echo "ok   $host runs this commit" || { echo "FAIL $host does not say it runs $SHA"; bad=1; }
  done
  [ $bad = 0 ] || { echo "The new services run but a page is wrong; see: docker compose -f $LIB/compose.yml logs" >&2; exit 1; }
}

case "${1:-status}" in
  release) release "${2:-}" ;;
  fence) fence ;;
  status) echo "commit: $SHA"; dc ps --format 'table {{.Service}}\t{{.Status}}' ;;
  mail) curl -fsS 'http://127.0.0.1:13025/api/v1/messages?limit=10' | jq -r '.messages[] | "\(.Created[0:19])  \(.To[0].Address)  \(.Subject)"' ;;
  job) [[ "${2:-}" =~ ^[a-z0-9_-]+$ ]] || { echo "usage: test-store job <id>" >&2; exit 2; }; call "$2" /api/cron/fanout "{\"jobId\":\"$2\"}" ;;
  stop) dc stop ;;
  start) fence; dc up -d --wait ;;
  documents)
    [[ "${2:-}" =~ ^https://[a-z0-9.-]+$ ]] || { echo "usage: test-store documents https://<host>" >&2; exit 2; }
    docker run --rm --network none -e "ISSUER=$2" -e KEY_FILE=/key.pem -v $ETC/identity.pem:/key.pem:ro -v $LIB/identity.mjs:/identity.mjs:ro node:20-alpine \
      sh -c 'node /identity.mjs documents /tmp && cat /tmp/openid-configuration && echo && cat /tmp/jwks && echo' ;;
  cloud)
    umask 077; new=$(mktemp); cat > "$new"
    keys='ISSUER|AWS_ROLE_ARN|MEDIA_BUCKET|PRIVATE_BUCKET|CDN_URL|AZURE_TENANT_ID|AZURE_CLIENT_ID|AZURE_KEY_VAULT_NAME'
    [ "$(grep -cE "^($keys)=[A-Za-z0-9:/._-]+$" "$new")" = 8 ] && [ "$(wc -l < "$new")" -eq 8 ] || { rm -f "$new"; echo "not cloud.sh's eight names" >&2; exit 2; }
    install -m 600 "$new" $ETC/cloud.env; rm -f "$new"; echo "cloud names saved" ;;
  *) sed -n 4,9p "$0" >&2; exit 2 ;;
esac

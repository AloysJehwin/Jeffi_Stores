#!/bin/bash
# The test store's one command on the Razer box (README.md). setup.sh installs it root-owned as
# /usr/local/sbin/test-store beside compose.yml and identity.mjs: a release changes none of the three.
#   test-store release <commit>             every stage below, in order
#   test-store build <commit>               that commit's images, built here, and its settings
#   test-store db <commit> platform|store   one database brought to that commit
#   test-store roll <commit> <service>      one service moved to it, with a smoke test
#   test-store finish <commit>              go live, the whole store's smoke test; the commit becomes the current one
#   test-store status | mail | stop | start
#   test-store logs <service> [lines]       what a service last wrote (storefront, or storefront-abroad)
#   test-store abroad up | down             the German store beside it, at the current commit, while it is tested
#   test-store job <id>                     one scheduled job now (infra/shared/store-core/src/lib/shared/cron-jobs.ts)
#   test-store certificate [abroad]         the owner's client certificate (.p12) on stdout, its password on stderr
#   test-store documents <issuer>           the token issuer's public documents; `cloud` takes cloud.sh's names on stdin
# The pipeline's SSH key is bound to `test-store --ssh`: the release stages and status, nothing else.
set -euo pipefail
ETC=/etc/jeffi/test-store
LIB=/usr/local/lib/jeffi-test-store
DATA=/data/jeffi-test
SOURCE=https://codeload.github.com/AloysJehwin/Jeffi_Stores/tar.gz
SELF=/usr/local/sbin/test-store
SERVICES='controller storefront admin business messaging documents'

if [ "${1:-}" = --ssh ]; then
  read -r -a a <<<"${SSH_ORIGINAL_COMMAND:-}"
  ok=false
  case "${a[0]:-} ${#a[@]} ${a[2]:-}" in
    'status 1 ') ok=true ;;
    'release 2 ' | 'build 2 ' | 'finish 2 ' | 'db 3 platform' | 'db 3 store' | 'roll 3 '*)
      [[ ${a[1]} =~ ^[0-9a-f]{40}$ ]] && { [ "${a[0]}" != roll ] || [[ " $SERVICES " == *" ${a[2]} "* ]]; } && ok=true ;;
  esac
  $ok && exec sudo -n $SELF "${a[@]}"
  echo "only: release|build|finish <40-character commit>, db <commit> platform|store, roll <commit> <service>, status" >&2; exit 2
fi
[ "$(id -u)" = 0 ] || exec sudo -n $SELF "$@"

# SLUG, ROOT_DOMAIN, SCHEME (setup.sh)
set -a; . $ETC/config; set +a
ABROAD="$SLUG-de"
CURRENT=$(cat $DATA/current 2>/dev/null || echo none)
# Each commit has its own settings, so one that fails half way leaves the current one's alone.
# The commit's deploy folder (deploy before the move, infra/deploy after): from its source at build, then its note,
# which the tools container can write, so it chooses between the two and nothing else.
at() { export SHA=$1 OUT=$DATA/out/$1; DEPLOY_DIR=deploy; [ "$(cat "$OUT/deploy-dir" 2>/dev/null)" != infra/deploy ] || DEPLOY_DIR=infra/deploy; }
at "$CURRENT"
say() { printf '\n== %s\n' "$*"; }
dc() { docker compose -f $LIB/compose.yml "$@"; }
tool() { local slug=$1; shift; dc run --rm -T -e "SLUG=$slug" tools "$@"; } # <store> <command>
mine() { docker ps "$@" --filter label=com.docker.compose.project=jeffi-test; }

# A stage of a release: one at a time on this box (a later one waits), each only after the one before it.
stage() {
  [[ "${1:-}" =~ ^[0-9a-f]{40}$ ]] || { echo "a 40-character commit is needed" >&2; exit 2; }
  [ -s $ETC/cloud.env ] || { echo "no cloud names yet: run infra/deploy/test-store/cloud.sh --apply from a Mac" >&2; exit 1; }
  if [ -z "${LOCKED:-}" ]; then exec 9>/run/lock/test-store; flock -w 5400 9 || { echo "another release is still running" >&2; exit 1; }; LOCKED=1; fi
  at "$1"
}
after() { [ -e "$OUT/.$1" ] || { echo "stage $1 has not run for ${SHA:0:12}" >&2; exit 1; }; }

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
  # The apps are built for one address, so a move builds the same commit again.
  [ "$(docker image inspect -f '{{index .Config.Labels "address"}}' "jeffi-test/$name:$SHA" 2>/dev/null)" = "$SCHEME://$ROOT_DOMAIN" ] && { echo "$name: already built"; return; }
  echo "$name: building"
  local log; log=$(mktemp)
  if ! docker buildx build --builder jeffi-test --load --provenance=false --label "address=$SCHEME://$ROOT_DOMAIN" -t "jeffi-test/$name:$SHA" "$@" "$SRC" >"$log" 2>&1; then
    tail -60 "$log" >&2; rm -f "$log"; echo "$name did not build" >&2; exit 1
  fi
  rm -f "$log"
}

do_build() {
  stage "$1"
  [ "$(df --output=avail -BG $DATA | tail -1 | tr -dc 0-9)" -ge 30 ] || { echo "less than 30 GB free on $DATA" >&2; exit 1; }
  fence

  say "Source at ${SHA:0:12}"
  SRC=$DATA/src; rm -rf $SRC; mkdir -p $SRC
  curl -fsSL --retry 5 --retry-delay 10 --retry-all-errors --max-time 300 -o $DATA/src.tgz "$SOURCE/$SHA"
  tar -xzf $DATA/src.tgz -C $SRC --strip-components=1 --no-same-owner; rm -f $DATA/src.tgz
  DEPLOY_DIR=deploy; [ ! -d $SRC/infra/deploy ] || DEPLOY_DIR=infra/deploy
  local f
  for f in compose.yml identity.mjs; do cmp -s $SRC/$DEPLOY_DIR/test-store/$f $LIB/$f || echo "note: $f differs from the installed one; run setup.sh again to take it"; done
  cmp -s $SRC/$DEPLOY_DIR/test-store/test-store.sh $SELF || echo "note: test-store.sh differs from the installed one; run setup.sh again to take it"

  say "Images"
  # A builder up for days holds 1.7 GB of the ceiling itself; it starts again with its cache at the next build.
  docker buildx stop jeffi-test >/dev/null 2>&1 || true
  named() { sed -n "s/^$1=//p" $ETC/cloud.env; }
  local next=(-f "$SRC/$DEPLOY_DIR/next-app.Dockerfile" --build-arg NEXT_BUILD_HEAP_MB=8192 --build-arg NEXT_BUILD_CHECKS=off --build-arg SKIP_DB_CHECK=true --build-arg JWT_SECRET=build-only
    --build-arg DATABASE_URL=postgresql://build:build@localhost:5432/build --build-arg "NEXT_PUBLIC_GIT_SHA=$SHA"
    --build-arg "NEXT_PUBLIC_APP_VERSION=$(jq -r .version $SRC/package.json)" --build-arg NEXT_PUBLIC_ENABLE_RAZORPAY=true --build-arg NEXT_PUBLIC_ENABLE_GST=true
    --build-arg "NEXT_PUBLIC_BASE_URL=$SCHEME://$SLUG.$ROOT_DOMAIN" --build-arg "NEXT_PUBLIC_APP_URL=$SCHEME://$SLUG.$ROOT_DOMAIN"
    --build-arg "PLATFORM_ROOT_DOMAIN=$ROOT_DOMAIN" --build-arg "CLOUDFRONT_URL=$(named CDN_URL)"
    --build-arg "S3_BUCKET_NAME=$(named MEDIA_BUCKET)" --build-arg "VAULT_S3_BUCKET=$(named PRIVATE_BUCKET)")
  build tools -f $SRC/$DEPLOY_DIR/test-store/tools.Dockerfile
  build messaging -f $SRC/$DEPLOY_DIR/services.Dockerfile --target messaging
  build documents -f $SRC/$DEPLOY_DIR/services.Dockerfile --target documents
  for f in controller storefront admin business; do build $f "${next[@]}" --build-arg "APP=$f-service"; done
  rm -rf $SRC

  say "Settings"
  mkdir -p "$OUT"; chmod 700 $DATA/out "$OUT"; echo "$DEPLOY_DIR" > "$OUT/deploy-dir"
  for f in store-db redis $SERVICES; do [ -e "$OUT/$f.env" ] || install -m 600 /dev/null "$OUT/$f.env"; done
  dc up -d --wait --wait-timeout 120 tokens
  tool "$SLUG" npx tsx $DEPLOY_DIR/test-store/settings.ts
  touch "$OUT/.build"
}

db_platform() {
  after build
  [ ! -e "$OUT/.platform" ] || { echo "platform database: already at ${SHA:0:12}"; return; }
  say "Platform database"
  dc up -d --wait --wait-timeout 180 platform-db store-db redis mail
  tool "$SLUG" bash $DEPLOY_DIR/test-store/db.sh
  touch "$OUT/.platform"
}

# A store's own database, through the release's controller in a container of its own, as live's one-off Job
# (infra/deploy/k8s/db/40-tenant-fanout.sh): it changes before any service moves.
store_data() { # <store>
  say "Store database"
  tool "$1" npx tsx $DEPLOY_DIR/test-store/store.ts
  dc run --rm -T --no-deps -e "DEPLOY_DIR=$DEPLOY_DIR" -e "FANOUT_BODY={\"gitSha\":\"$SHA\",\"slug\":\"$1\"}" controller sh -c '
    node $DEPLOY_DIR/load-secrets.mjs >/tmp/app.log 2>&1 & n=0
    until wget -q -O /dev/null --header "Host: localhost" http://127.0.0.1:3000/api/health; do
      n=$((n + 1)); [ $n -lt 90 ] || { tail -40 /tmp/app.log; echo "the controller did not start"; exit 1; }; sleep 2
    done
    for c in tenant_schema_fanout:fanout tenant_migration_files:files-fanout; do
      echo "== ${c%%:*}"
      SPAWN_APP=1 APP_ENTRY=$DEPLOY_DIR/k8s-cron.mjs APP_CWD=. APP_ARGS="${c%%:*} POST /api/internal/migrations/${c#*:}" CRON_TARGET=http://127.0.0.1:3000 \
        CRON_BODY="$FANOUT_BODY" CRON_VERBOSE=1 CRON_TIMEOUT_MS=1500000 node $DEPLOY_DIR/load-secrets.mjs || { tail -40 /tmp/app.log; exit 1; }
    done'
  tool "$1" npx tsx $DEPLOY_DIR/test-store/provision.ts before
}
db_store() { db_platform; store_data "$SLUG"; touch "$OUT/.store"; }

do_db() {
  stage "$1"
  case "${2:-}" in platform) db_platform ;; store) db_store ;; *) echo "platform or store" >&2; exit 2 ;; esac
}

# The controller brings the edge and its routes, as on live.
do_roll() {
  stage "$1"; after store
  [[ " $SERVICES " == *" ${2:-} "* ]] || { echo "one of: $SERVICES" >&2; exit 2; }
  say "$2 at ${SHA:0:12}"
  local also=(); [ "$2" != controller ] || also=(edge)
  dc up -d --no-deps --wait --wait-timeout 420 "$2" ${also[@]+"${also[@]}"} || { dc logs --tail 60 "$2"; exit 1; }
  smoke "$2"
}

do_finish() {
  stage "$1"; after store
  say "Going live"
  tool "$SLUG" npx tsx $DEPLOY_DIR/test-store/provision.ts after
  say "Smoke test"
  local s; for s in $SERVICES; do
    [ "$(mine --filter "label=com.docker.compose.service=$s" --filter health=healthy --format '{{.Image}}')" = "jeffi-test/$s:$SHA" ] || { echo "$s does not run ${SHA:0:12}" >&2; exit 1; }
    smoke $s
  done
  echo "$SHA" > $DATA/current
  # The current and the previous commit stay, so going back is quick.
  docker images --format '{{.Repository}}:{{.Tag}}' 'jeffi-test/*' | grep -v -e ":$SHA$" -e ":$CURRENT$" | xargs -r docker rmi >/dev/null 2>&1 || true
  find $DATA/out -mindepth 1 -maxdepth 1 ! -name "$SHA" ! -name "$CURRENT" -exec rm -rf {} +
  docker buildx prune --builder jeffi-test -f --max-used-space 40gb >/dev/null 2>&1 || true
  say "The test store runs ${SHA:0:12}"
  [ "$CURRENT" = none ] || [ "$CURRENT" = "$SHA" ] || echo "Back to the one before: test-store release $CURRENT"
}

do_release() {
  local t0=$SECONDS s
  do_build "$1"; db_store
  for s in $SERVICES; do do_roll "$1" $s; done
  do_finish "$1"; echo "$(((SECONDS - t0) / 60)) minutes"
}

# The German store (stores.ts), on the platform, images and settings of the current commit. Up only while it is tested:
# this box is short of memory. Run it again after a release to move it on.
do_abroad() {
  local s apps='storefront admin business messaging documents'
  local on=(); for s in $apps; do on+=("$s-abroad"); done
  export COMPOSE_PROFILES=abroad
  case "${1:-}" in
    up)
      stage "$CURRENT"
      [ -s "$OUT/abroad/store-db.env" ] || { echo "${SHA:0:12} has no settings for it: release a newer commit" >&2; exit 1; }
      dc up -d --wait --wait-timeout 180 store-db-abroad redis-abroad
      store_data "$ABROAD"
      say "$ABROAD at ${SHA:0:12}"
      dc up -d --no-deps --wait --wait-timeout 420 "${on[@]}" || { dc logs --tail 40 "${on[@]}"; exit 1; }
      tool "$ABROAD" npx tsx $DEPLOY_DIR/test-store/provision.ts after
      for s in $apps; do smoke $s -abroad; done ;;
    down) dc stop "${on[@]}" redis-abroad store-db-abroad ;;
    *) echo "abroad up or down" >&2; exit 2 ;;
  esac
}

# One column of the owner's current client certificate, from that store's database.
owner_cert() { dc exec -T "$1" psql -U jeffi jeffi_stores -qAtX -c "SELECT $2 FROM admin_certificates WHERE is_revoked IS NOT TRUE AND expires_at > now() AND p12_data IS NOT NULL ORDER BY created_at DESC LIMIT 1" </dev/null; }

# A service's pages as a visitor gets them, through the edge, and the commit the app says it runs.
smoke() { # <service> [-abroad]
  local in=${2:-} slug=$SLUG; [ -z "$in" ] || slug=$ABROAD
  local bad=0 host path want as code cert='' login="admin-$slug /login 200"$'\n'"admin-$slug /admin 200|30[2378]"
  # On the public address the admin opens only to a certificate, which live's edge passes on in this header. A new store
  # has none until it goes live.
  if [ "$1" = admin ] && [ "$SCHEME" = https ]; then
    cert=$(owner_cert store-db$in "encode(p12_data, 'base64')" | base64 -d | openssl pkcs12 -nokeys -clcerts -passin file:<(owner_cert store-db$in p12_password) 2>/dev/null | openssl x509 -outform der 2>/dev/null | base64 -w0 | sed 's/+/%2B/g') || cert=''
    login="admin-$slug /login 403"; [ -z "$cert" ] || login+=$'\n'"admin-$slug /login 200 owner"$'\n'"admin-$slug /admin 30[2378] owner"
  fi
  while read -r host path want as; do
    [ -n "$host" ] || continue
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 --retry 6 --retry-delay 5 --retry-all-errors -H "Host: $host.$ROOT_DOMAIN" -H "X-Forwarded-Proto: $SCHEME" ${as:+-H "X-Forwarded-Tls-Client-Cert: $cert"} "http://127.0.0.1:13000$path" || true)
    [[ $code =~ ^($want)$ ]] && echo "ok   $code $host$path${as:+ as the $as}" || { echo "FAIL $code $host$path${as:+ as the $as} (want $want)"; bad=1; }
  done <<<"$(case $1 in
    storefront) printf '%s\n' "$slug / 200" "$slug /products 200" "vault-$slug / 200|30[2378]" "forms-$slug / 200|30[2378]|404" ;;
    admin) echo "$login" ;;
    business) echo "$slug.business / 200|30[2378]" ;;
  esac)"
  # Asked of the service itself: the edge sends every host's /api/health to the storefront.
  case $1 in controller | storefront | admin | business)
    [[ $(dc exec -T "$1$in" wget -q -T 20 -O - http://127.0.0.1:3000/api/health 2>/dev/null) == *"$SHA"* ]] && echo "ok   $1$in runs this commit" || { echo "FAIL $1$in does not say it runs $SHA"; bad=1; } ;;
  esac
  [ $bad = 0 ] || { echo "$1$in runs but a page is wrong" >&2; dc logs --tail 40 "$1$in" >&2; exit 1; }
}

case "${1:-status}" in
  release | build | finish) "do_$1" "${2:-}" ;;
  db | roll) "do_$1" "${2:-}" "${3:-}" ;;
  abroad) do_abroad "${2:-}" ;;
  fence) fence ;;
  status) echo "commit: $CURRENT"; mine --format 'table {{.Label "com.docker.compose.service"}}\t{{.Status}}\t{{.Image}}' ;;
  mail) curl -fsS 'http://127.0.0.1:13025/api/v1/messages?limit=10' | jq -r '.messages[] | "\(.Created[0:19])  \(.To[0].Address)  \(.Subject)"' ;;
  logs) [[ "${2:-}" =~ ^[a-z-]+$ && "${3:-200}" =~ ^[0-9]+$ ]] || { echo "usage: test-store logs <service> [lines]" >&2; exit 2; }
    [[ $2 != *-abroad ]] || export COMPOSE_PROFILES=abroad
    dc logs --no-color --no-log-prefix --tail "${3:-200}" "$2" ;;
  job) [[ "${2:-}" =~ ^[a-z0-9_-]+$ ]] || { echo "usage: test-store job <id>" >&2; exit 2; }
    dc exec -T -e SPAWN_APP=1 -e APP_ENTRY=$DEPLOY_DIR/k8s-cron.mjs -e APP_CWD=. -e "APP_ARGS=$2 POST /api/cron/fanout" -e "CRON_BODY={\"jobId\":\"$2\"}" -e "CRON_HOST=$ROOT_DOMAIN" \
      -e CRON_TARGET=http://127.0.0.1:3000 -e CRON_VERBOSE=1 -e CRON_TIMEOUT_MS=1500000 controller node $DEPLOY_DIR/load-secrets.mjs ;;
  certificate)
    [ ! -t 1 ] || { echo "send it to a file: test-store certificate > teststore-owner.p12" >&2; exit 2; }
    db=store-db; [ "${2:-}" != abroad ] || { db=store-db-abroad; export COMPOSE_PROFILES=abroad; }
    owner_cert $db "encode(p12_data, 'base64')" | base64 -d; echo "password: $(owner_cert $db p12_password)" >&2 ;;
  stop) mine -q | xargs -r docker stop >/dev/null ;;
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
  *) sed -n 4,15p "$0" >&2; exit 2 ;;
esac

#!/bin/bash
# Prepare the Razer box for the test store, or take new copies of the fixed files (compose.yml, test-store.sh,
# identity.mjs). Run on the box as root from a copy of infra/deploy/test-store; safe to run again: keys and passwords are
# made once. It touches Docker only (k3s and what it serves are left alone) and refuses to move Docker's storage when
# Docker already holds something.
#   sudo bash setup.sh [--deploy-key <file.pub>]     the pipeline's public key, bound to `test-store --ssh`
#   sudo bash setup.sh --public <domain>             move it from localhost to live's domain (README.md, Address)
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
HERE=$(cd "$(dirname "$0")" && pwd)
ETC=/etc/jeffi/test-store; LIB=/usr/local/lib/jeffi-test-store; DATA=/data/jeffi-test
SLUG=${SLUG:-teststore}; ROOT_DOMAIN=${ROOT_DOMAIN:-localhost}; SCHEME=${SCHEME:-http}
for c in docker jq openssl flock curl iptables; do command -v $c >/dev/null || { echo "$c is not installed" >&2; exit 1; }; done
[[ $SLUG =~ ^[a-z0-9][a-z0-9-]{1,40}$ && $ROOT_DOMAIN =~ ^[a-z0-9.-]+$ && $SCHEME =~ ^https?$ ]] || { echo "bad SLUG, ROOT_DOMAIN or SCHEME" >&2; exit 1; }

# The system disk is nearly full, so images, volumes and builds live on /data. Public DNS servers, because the fence
# below also keeps the containers off the home router.
if [ "$(docker info -f '{{.DockerRootDir}}')" != /data/docker ]; then
  [ -z "$(docker ps -aq)$(docker images -q)$(docker volume ls -q)" ] || { echo "Docker already holds containers, images or volumes; not moving it" >&2; exit 1; }
  [ ! -e /etc/docker/daemon.json ] || { echo "/etc/docker/daemon.json exists; add data-root and dns to it by hand" >&2; exit 1; }
  mkdir -p /etc/docker /data/docker; chmod 711 /data/docker
  printf '{ "data-root": "/data/docker", "dns": ["1.1.1.1", "8.8.8.8"] }\n' > /etc/docker/daemon.json
  systemctl restart docker
  echo "Docker's storage is now /data/docker"
fi
# Docker keeps its images with containerd, not under data-root. Left on the system disk they filled it once, and the k3s
# cluster shut live's text reading down.
if [ "$(docker info -f '{{.Driver}}')" = overlayfs ] && [ "$(containerd config dump 2>/dev/null | sed -nE "s/^root = ['\"](.*)['\"]$/\1/p")" != /data/containerd ]; then
  [ ! -e /etc/containerd/config.toml ] || { echo "/etc/containerd/config.toml exists; set root = \"/data/containerd\" in it by hand" >&2; exit 1; }
  [ -z "$(docker images -q)" ] || { echo "Docker already holds images: stop docker and containerd, copy /var/lib/containerd to /data/containerd, then run this again" >&2; exit 1; }
  mkdir -p /etc/containerd; install -d -m 711 /data/containerd
  printf 'version = 2\nroot = "/data/containerd"\n' > /etc/containerd/config.toml
  systemctl stop docker.socket docker; systemctl restart containerd; systemctl start docker.socket docker
  echo "Docker's images are now in /data/containerd"
fi

install -d -m 700 $ETC $ETC/tls $DATA; install -d -m 755 $LIB $ETC/tls/pg $ETC/tls/mail
[ -e $ETC/config ] || printf 'SLUG=%s\nROOT_DOMAIN=%s\nSCHEME=%s\n' "$SLUG" "$ROOT_DOMAIN" "$SCHEME" > $ETC/config
if [ "${1:-}" = --public ]; then
  [[ ${2:-} =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || { echo "--public <domain>" >&2; exit 2; }
  sed -i -e "s/^ROOT_DOMAIN=.*/ROOT_DOMAIN=$2/" -e 's/^SCHEME=.*/SCHEME=https/' $ETC/config
  # Live's edge comes in over the tailnet, whose own rules say who may use the port.
  tailscale serve --bg --tcp 13000 tcp://127.0.0.1:13000 >/dev/null
  echo "Its address is now https://$(sed -n 's/^SLUG=//p' $ETC/config).$2. Release again: the apps are built for one address"
fi
. $ETC/config
install -m 755 "$HERE/test-store.sh" /usr/local/sbin/test-store
install -m 644 "$HERE/compose.yml" "$HERE/identity.mjs" $LIB/

umask 077
# The key behind the AWS role and the Azure identity. It never leaves this box; only its public half is published.
[ -e $ETC/identity.pem ] || openssl genpkey -quiet -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out $ETC/identity.pem
# 999 is postgres inside its image.
[ -e $ETC/platform-db.pw ] || openssl rand -hex 32 | tr -d '\n' > $ETC/platform-db.pw
chown 0:999 $ETC/platform-db.pw; chmod 440 $ETC/platform-db.pw

# A private CA that only the store's containers trust, for both databases and the mailbox.
if [ ! -e $ETC/tls/ca.key ]; then
  openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 3650 -subj '/CN=Jeffi test store CA' \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign' -keyout $ETC/tls/ca.key -out $ETC/tls/ca.pem 2>/dev/null
fi
cert() { # <path without extension> <DNS names>
  [ -e "$1.pem" ] && openssl x509 -in "$1.pem" -noout -checkend 2592000 >/dev/null &&
    [ "$(openssl x509 -in "$1.pem" -noout -ext subjectAltName | tail -1 | tr -d ' ')" = "$2" ] && return
  local csr ext; csr=$(mktemp); ext=$(mktemp)
  printf 'subjectAltName=%s\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' "$2" > "$ext"
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj '/CN=jeffi-test' -keyout "$1.key" -out "$csr" 2>/dev/null
  openssl x509 -req -in "$csr" -CA $ETC/tls/ca.pem -CAkey $ETC/tls/ca.key -CAcreateserial -days 1825 -extfile "$ext" -out "$1.pem" 2>/dev/null
  rm -f "$csr" "$ext"
}
cert $ETC/tls/pg/pg "DNS:platform-db,DNS:store-db,DNS:$SLUG-postgres.tenant-$SLUG.svc.cluster.local,DNS:$SLUG-de-postgres.tenant-$SLUG-de.svc.cluster.local"
cert $ETC/tls/mail/mail 'DNS:email-smtp.us-east-1.amazonaws.com'
chmod 644 $ETC/tls/ca.pem $ETC/tls/pg/pg.pem $ETC/tls/mail/mail.pem
chown 0:999 $ETC/tls/pg/pg.key; chmod 640 $ETC/tls/pg/pg.key

docker buildx inspect jeffi-test >/dev/null 2>&1 ||
  docker buildx create --name jeffi-test --driver docker-container --driver-opt memory=14g --driver-opt memory-swap=14g --driver-opt cpu-shares=256 >/dev/null

cat > /etc/systemd/system/jeffi-test-fence.service <<'U'
[Unit]
Description=Keep the test store's containers off this box's services and networks
After=docker.service
Requires=docker.service
PartOf=docker.service
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/test-store fence
[Install]
WantedBy=docker.service
U
systemctl daemon-reload; systemctl enable -q jeffi-test-fence; systemctl restart jeffi-test-fence

if [ "${1:-}" = --deploy-key ]; then
  user=${SUDO_USER:?run with sudo from the login the pipeline uses}
  keys=$(getent passwd "$user" | cut -d: -f6)/.ssh/authorized_keys
  ssh-keygen -lf "${2:?public key file}" >/dev/null
  grep -qF "$(cut -d' ' -f2 "$2")" "$keys" || printf 'restrict,command="/usr/local/sbin/test-store --ssh" %s\n' "$(head -1 "$2")" >> "$keys"
  echo "pipeline key allowed for $user: releases only"
fi
echo "Ready: $SLUG.$ROOT_DOMAIN. Next: cloud.sh --apply from a Mac, then test-store release <commit>."

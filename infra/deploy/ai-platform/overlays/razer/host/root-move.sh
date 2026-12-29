#!/usr/bin/env bash
# Moves the running root file system into the ext4 partition mounted at /data, so one partition holds both.
# Phases, in order: check, copy (while everything runs), switch (the window, then restart), verify, finish,
# grow (days later: deletes the old root partition and grows the new root over it). Until grow the old root
# still boots, and undo (run on the old system) puts the data partition back as it was.
# Times, traps and the way back: infra/docs/ops/razer-box-cleanup.md. Rehearsal on an image: root-move-rehearse.sh.
set -euo pipefail
shopt -s nullglob dotglob

OLD_ROOT=${OLD_ROOT:-/}     # the root being moved
DATA=${DATA:-/data}         # mount point of the partition that becomes the root
NEW_ROOT=${NEW_ROOT:-/}     # verify, finish, grow: the moved root
ESP=${ESP:-/boot/efi}
REHEARSAL=${REHEARSAL:-}    # a rehearsal's work dir: no services or boot loader, only loop devices backed by files in it
UNITS=${UNITS:-k3s docker.socket docker containerd ollama razer-sd postgresql n8n job-api nginx cloudflared snapd.socket snapd cron anacron unattended-upgrades}
STAGE=.root-move            # the copy, at the top of the data partition until the switch
STATE=etc/root-move.state
FALLBACK=mnt/newroot        # where the old system mounts the moved root after the switch
OR=${OLD_ROOT%/} NR=${NEW_ROOT%/}  # for joining paths
REL=${DATA#"$OR"}           # the data mount point as the old root's fstab names it
VIEWS=${REHEARSAL:-/run}
export OLD_ROOT DATA STAGE REL VIEWS

die() { echo "root-move: $*${AFTER:+. $AFTER}" >&2; exit 1; }   # AFTER: what the founder must know once services are stopped
log() { printf '%s  %s\n' "$(date +%T)" "$*"; }
real() { [ -z "$REHEARSAL" ]; }
confirm() { # confirm <what> <word>: the founder types <word>; CONFIRM=<word> answers for a rehearsal
  echo "$1"; [ "${CONFIRM:-}" = "$2" ] && return 0
  local a; read -r -p "Type $2 to go on: " a </dev/tty; [ "$a" = "$2" ] || die "stopped; nothing more changed"
}
part_of() { findmnt -nfo SOURCE -M "$1" || die "$1 is not a mount point"; }
uuid_of() { blkid -s UUID -o value "$1"; }
disk_of() { echo "/dev/$(lsblk -dno PKNAME "$1")"; }
sysfs() { cat "/sys/class/block/$(basename "$1")/$2"; }

[ "$(id -u)" = 0 ] || die "run it with sudo"
[ "$(hostname)" = "${BOX:-unset}" ] || die "BOX must be this machine's hostname: run this on the Razer box itself"
case "$REL" in /*/*|/|"") die "$DATA must be a top-level mount point of $OLD_ROOT";; esac
if [ -n "$REHEARSAL" ]; then
  for p in "$OLD_ROOT" "$DATA" "$NEW_ROOT" "$ESP"; do case "$p" in "$REHEARSAL"/*) ;; *) die "rehearsal: $p is outside $REHEARSAL";; esac; done
fi
guard_disk() { # in a rehearsal, only a loop device backed by a file in the work dir
  real && return 0
  case "$1" in /dev/loop*) ;; *) die "rehearsal refuses $1";; esac
  case "$(losetup -n -O BACK-FILE "$1")" in "$REHEARSAL"/*) ;; *) die "rehearsal: $1 is not backed by a file in $REHEARSAL";; esac
}
view_run() { # view_run '<code>': <code> sees the old root at $V without the file systems mounted below it
  unshare -m --propagation private bash -euc 'V=$(mktemp -d "$VIEWS/root-move-view.XXXXXX"); mount --bind "$OLD_ROOT" "$V"
    rc=0; eval "$1" || rc=$?; umount "$V"; rmdir "$V"; exit $rc' _ "$1"
}
RS="rsync -aHAXSx --numeric-ids --delete --exclude=/swapfile --exclude=/swap.img --exclude='/tmp/*' --exclude=/lost+found"
sync_pass() { # sync_pass <label> <prefix>: the old root into the stage; exit 24 (files vanished meanwhile) is fine
  local t=$SECONDS rc=0
  view_run "$2 $RS --info=stats1 \"\$V/\" \"\$DATA/\$STAGE/\"" || rc=$?
  [ "$rc" = 0 ] || [ "$rc" = 24 ] || die "rsync failed ($rc); nothing outside $DATA/$STAGE changed"
  log "$1 took $((SECONDS - t)) s"
}
identify() {
  OLD_DEV=$(part_of "$OLD_ROOT"); NEW_DEV=$(part_of "$DATA")
  OLD_UUID=$(uuid_of "$OLD_DEV"); NEW_UUID=$(uuid_of "$NEW_DEV"); DISK=$(disk_of "$NEW_DEV")
  OLD_NUM=$(sysfs "$OLD_DEV" partition); NEW_NUM=$(sysfs "$NEW_DEV" partition)
  [ "$(disk_of "$OLD_DEV")" = "$DISK" ] || die "the root and $DATA are on different disks"
  for d in "$OLD_DEV" "$NEW_DEV"; do [ "$(blkid -s TYPE -o value "$d")" = ext4 ] || die "$d is not ext4"; done
  guard_disk "$DISK"
}
# shellcheck disable=SC1090 # the state file this script wrote
load_state() { local f=${1:-$NR/$STATE}; [ -f "$f" ] || die "no $f: run switch first"; . "$f"; guard_disk "$DISK"; }
fstab_new() { # the moved root's fstab: its own UUID on /, no data line
  awk -v uuid="UUID=$NEW_UUID" -v rel="$REL" '/^[ \t]*#/ || NF < 2 { print; next }
    $2 == "/" { $1 = uuid; print; next }
    $2 == rel { print "# root-move: this partition is the root now: " $0; next } { print }' "$1"
}
fstab_old() { # the old root's fstab after the switch: the moved root at /mnt/newroot, its data folder bound to /data
  awk -v uuid="UUID=$NEW_UUID" -v rel="$REL" -v mnt="/$FALLBACK" '/^[ \t]*#/ || NF < 2 { print; next }
    $2 == rel { print "# root-move: " $0; print uuid, mnt, "ext4", "defaults,noatime,nofail", 0, 2
      print mnt rel, rel, "none", "bind,nofail,x-systemd.requires-mounts-for=" mnt, 0, 0; next } { print }' "$1"
}
menu_entry() { # menu_entry <id> <title> <uuid>: a grub.d script handing over to that root's own menu
  cat <<EOF
#!/bin/sh
exec tail -n +3 \$0
menuentry '$2' --id $1 {
	search --no-floppy --fs-uuid --set=root $3
	set prefix=(\$root)/boot/grub
	configfile \$prefix/grub.cfg
}
EOF
}
list_units() { # what the window stops: active timers and $UNITS; running containers, by whether Docker restarts them
  local u c
  STOPPED=$(systemctl list-units --type=timer --state=active --no-legend --plain | awk '{printf "%s ", $1}')
  for u in $UNITS; do if systemctl is-active -q "$u"; then STOPPED="$STOPPED$u "; fi; done
  c=$(docker ps -q 2>/dev/null | xargs -r docker inspect -f '{{.Name}} {{.HostConfig.RestartPolicy.Name}}' 2>/dev/null || true)
  CONTAINERS=$(awk '$2 == "always" || $2 == "unless-stopped" { print substr($1, 2) }' <<<"$c" | sort | xargs)
  MANUAL=$(awk 'NF == 2 && $2 != "always" && $2 != "unless-stopped" { print substr($1, 2) }' <<<"$c" | sort | xargs)
}
stop_units() {
  list_units
  log "stopping $STOPPED"
  systemctl stop $STOPPED
  [ ! -x /usr/local/bin/k3s-killall.sh ] || /usr/local/bin/k3s-killall.sh >/dev/null 2>&1 || true
}

cmd_check() {
  identify
  [ ! -e "$OR/$STATE" ] || die "the switch was done already ($OR/$STATE): restart, or run undo on the old system"
  local used avail iused ifree hidden swap=0 sw
  used=$(df -B1 --output=used "$OLD_ROOT" | tail -1); avail=$(df -B1 --output=avail "$DATA" | tail -1)
  iused=$(df --output=iused "$OLD_ROOT" | tail -1); ifree=$(df --output=iavail "$DATA" | tail -1)
  log "old root $OLD_DEV ($OLD_UUID): $((used >> 30)) GiB used, $iused files"
  log "new root $NEW_DEV ($NEW_UUID) at $DATA: $((avail >> 30)) GiB free, $ifree files free"
  if [ -d "$DATA/$STAGE" ]; then  # the copy holds most of it: room for a new swap file and the last changes
    for sw in "$OR/swapfile" "$OR/swap.img"; do if [ -f "$sw" ]; then swap=$((swap + $(stat -c %s "$sw"))); fi; done
    [ "$avail" -gt $((swap + (1 << 30))) ] || die "less than $(((swap >> 30) + 1)) GiB free in $DATA"
  else
    [ "$avail" -gt $((used + used / 10 + (1 << 30))) ] || die "not enough room in $DATA"
    [ "$ifree" -gt $((iused * 2)) ] || die "not enough free inodes in $DATA"
  fi
  hidden=$(view_run 'ls -A "$V$REL"'); [ -z "$hidden" ] || die "files hidden under $REL on the old root: $hidden"
  [ ! -e "$DATA/$STAGE/lost+found" ] || die "$DATA/$STAGE/lost+found must not exist"
  log "kernels: $(cd "$OR/boot" && echo vmlinuz-*); swap file: $(cd "$OLD_ROOT" && echo swapfil[e] swap.im[g])"
  if real; then
    list_units; log "the window stops: $STOPPED"
    log "containers Docker starts again by itself: ${CONTAINERS:-none}; not by itself: ${MANUAL:-none}"
  fi
  log "check passed"
}

cmd_copy() {
  cmd_check
  mkdir -p "$DATA/$STAGE"
  sync_pass "copy (services running)" "ionice -c3 nice -n10"
  log "copy can be repeated; switch next, in a quiet hour"
}

cmd_switch() {
  cmd_check
  local S=$DATA/$STAGE t0=$SECONDS below users d sw cfg
  [ -d "$S/etc" ] || die "run copy first"
  [ -z "$(ls -A "$S$REL" 2>/dev/null)" ] || die "$S$REL is not empty"
  confirm "Stops the services, copies the last changes, makes $NEW_DEV the root and starts it once at the next boot." MOVE
  STOPPED="" CONTAINERS="" MANUAL=""
  real && { stop_units; AFTER="The services are stopped: sudo reboot brings them back"; }
  below=$(findmnt -rno TARGET | awk -v d="$DATA/" 'index($0, d) == 1')
  [ -z "$below" ] || die "still mounted below $DATA: $below"
  users=$(fuser -m "$DATA" 2>/dev/null | xargs || true)
  if [ -n "$users" ]; then
    ps -o pid=,comm=,args= -p "${users// /,}" | cut -c1-120
    confirm "These programs still use $DATA; they keep running on the old paths until the restart." CONTINUE
  fi
  real && { journalctl --flush --rotate >/dev/null 2>&1 || true; }
  sync_pass "final pass" ""
  for d in var/lib etc root; do   # databases and settings once more, by content
    [ ! -d "$OR/$d" ] || view_run "rsync -aHAXSx --numeric-ids -c --delete \"\$V/$d/\" \"\$DATA/\$STAGE/$d/\"" || die "checksum pass on /$d failed"
  done
  cp -a "$S/etc/fstab" "$S/etc/fstab.before-root-move"; fstab_new "$S/etc/fstab.before-root-move" > "$S/etc/fstab"
  for sw in swapfile swap.img; do
    [ -f "$OR/$sw" ] || continue
    fallocate -l "$(stat -c %s "$OR/$sw")" "$S/$sw"; chmod 600 "$S/$sw"; mkswap "$S/$sw" >/dev/null
  done
  printf '%s\n' "OLD_UUID=$OLD_UUID" "NEW_UUID=$NEW_UUID" "DISK=$DISK" "OLD_NUM=$OLD_NUM" "NEW_NUM=$NEW_NUM" \
    "CONTAINERS=\"$CONTAINERS\"" "MANUAL=\"$MANUAL\"" "STOPPED=\"$STOPPED\"" "SWITCHED=$(date -Is)" > "$S/$STATE"
  cp "$S/$STATE" "$OR/$STATE"; mkdir -p "$OR/$FALLBACK"
  cp -a "$OR/etc/fstab" "$OR/etc/fstab.before-root-move"; fstab_old "$OR/etc/fstab.before-root-move" > "$OR/etc/fstab.root-move"
  mkdir -p "$S$REL"
  ( cd "$DATA" || exit 1   # renames only: the data stays where it is on disk
    for e in *; do case "$e" in lost+found|"$STAGE") ;; *) mv -- "$e" "$STAGE$REL/" || exit 1 ;; esac; done
    for e in "$STAGE"/*; do mv -- "$e" . || exit 1; done
    rmdir "$STAGE" ) || { AFTER=""; die "the layout swap stopped halfway. Nothing is lost: every entry is in $DATA, $DATA/$STAGE or $DATA/$STAGE$REL; put them back before restarting"; }
  mv "$OR/etc/fstab.root-move" "$OR/etc/fstab"
  log "layout swapped: what was in $DATA is now in $DATA$REL; the old system mounts it at $REL as before"
  if real; then
    cfg=$DATA/boot/grub/grub.cfg
    for d in dev dev/pts proc sys run; do mount --bind "/$d" "$DATA/$d"; done
    d=0; chroot "$DATA" update-grub >"$DATA/root/root-move-grub.log" 2>&1 || d=$?
    for sw in run sys proc dev/pts dev; do umount "$DATA/$sw"; done
    [ "$d" = 0 ] && awk '$1 == "linux" {print; exit}' "$cfg" | grep "root=UUID=$NEW_UUID" >/dev/null \
      || die "update-grub in the moved root failed ($DATA/root/root-move-grub.log). Nothing boots it yet: restart (the old system comes up with the data at $REL) and run undo there"
    menu_entry root-move-new "Ubuntu, moved root" "$NEW_UUID" > /etc/grub.d/42_root-move
    chmod 755 /etc/grub.d/42_root-move
    update-grub >/dev/null 2>&1 || die "update-grub failed on the old root; restart (the old system comes up) and run undo there"
    grub-reboot root-move-new
    [ "$(grub-editenv list | sed -n 's/^next_entry=//p')" = root-move-new ] || die "grub-reboot did not take"
  fi
  log "switch done in $((SECONDS - t0)) s. Now restart: sudo reboot"
  log "Not back within 10 minutes? Switch it off and on: the old system starts, with the data at $REL as before."
}

containers_back() { local n; for n in $CONTAINERS; do [ "$(docker inspect -f '{{.State.Running}}' "$n" 2>/dev/null)" = true ] || return 1; done; }
pods_up() { # every ai-platform pod running and ready, or completed
  k3s kubectl -n ai-platform get pods --no-headers 2>/dev/null \
    | awk '{ split($2, r, "/"); n++; if ($3 != "Completed" && ($3 != "Running" || r[1] != r[2])) bad = 1 } END { exit !(n && !bad) }'
}

FAIL=0
chk() { if eval "$2" >/dev/null 2>&1; then echo "PASS  $1"; else echo "FAIL  $1"; FAIL=1; fi; }
wait_chk() { for _ in $(seq 30); do eval "$2" >/dev/null 2>&1 && break; sleep 10; done; chk "$1" "$2"; }
live_checks() { # the stopped services, the driver, k3s and its pods, ollama, the containers (each waits up to 5 minutes)
  local u
  chk "swap in use" '[ -n "$(swapon --noheadings)" ]'
  for u in $STOPPED; do case "$u" in *.timer|*.socket|snapd|anacron|unattended-upgrades) continue;; esac
    wait_chk "$u runs" "systemctl is-active -q $u"; done
  chk "graphics driver loaded" 'grep -q NVRM /proc/driver/nvidia/version'
  wait_chk "k3s node ready" 'k3s kubectl get nodes --no-headers | awk "\$2 ~ /^Ready/ {ok = 1} END {exit !ok}"'
  wait_chk "ai-platform pods up" pods_up
  chk "ollama answers" 'curl -fsS --max-time 5 http://127.0.0.1:11434/api/version'
  wait_chk "docker containers back: $CONTAINERS" containers_back
  [ -z "${MANUAL:-}" ] || echo "INFO  Docker does not start these by itself; start them if still needed: $MANUAL"
  echo "INFO  gateway: $(curl -sS --max-time 5 "http://$(k3s kubectl get node -o jsonpath='{.items[0].status.addresses[0].address}'):8080/readyz" 2>&1 | head -c 200)"
  echo "INFO  chat calls to ollama in the last 10 minutes: $(journalctl -u ollama --since -10min -o cat 2>/dev/null | grep -c '/api/chat' || true)"
  echo "INFO  failed units: $(systemctl --failed --no-legend --plain | awk '{printf "%s ", $1}')"
}

cmd_verify() {
  load_state
  chk "the root is the moved partition" '[ "$(uuid_of "$(part_of "$NEW_ROOT")")" = "$NEW_UUID" ]'
  chk "$REL is a folder on it" '[ -d "$NR$REL" ] && ! mountpoint -q "$NR$REL"'
  chk "the swap file is made" '[ ! -e "$NR/swapfile" ] || [ "$(blkid -p -s TYPE -o value "$NR/swapfile")" = swap ]'
  real && live_checks
  [ "$FAIL" = 0 ] || die "verify failed (FAIL lines): fix them and run verify again, or switch the box off and on to start the old system (until finish)"
  log "verify passed; finish makes the moved root the default"
}

cmd_finish() {
  load_state
  [ "$(uuid_of "$(part_of "$NEW_ROOT")")" = "$NEW_UUID" ] || die "run finish on the moved root"
  local stub="$ESP/EFI/ubuntu/grub.cfg"
  grep -q "$OLD_UUID" "$stub" || die "$stub does not start the old root (finished already?)"
  confirm "The boot loader will start the moved root by default; the old root stays in the menu until grow." BOOT
  tar -C "$ESP" -cf "$NR/root/esp-before-root-move.tar" .
  sed -i "s/$OLD_UUID/$NEW_UUID/" "$stub"
  grep -q "$NEW_UUID" "$stub" || die "the stub did not change"
  if real; then
    menu_entry root-move-old "Ubuntu, old root (before the move)" "$OLD_UUID" > /etc/grub.d/42_root-move-old
    chmod 755 /etc/grub.d/42_root-move-old; update-grub >/dev/null 2>&1 || die "update-grub failed"
  fi
  log "finish done. Restart once more (sudo reboot): it must come back on the moved root by itself."
}

cmd_grow() {
  load_state
  local newdev olddev ns nz os t=$SECONDS
  newdev=$(part_of "$NEW_ROOT"); [ "$(uuid_of "$newdev")" = "$NEW_UUID" ] || die "run grow on the moved root"
  grep -q "$NEW_UUID" "$ESP/EFI/ubuntu/grub.cfg" || die "run finish first"
  olddev=$(blkid -U "$OLD_UUID") || die "the old root ($OLD_UUID) is not there"
  [ "$(disk_of "$olddev")" = "$DISK" ] && [ "$(sysfs "$olddev" partition)" = "$OLD_NUM" ] \
    && [ "$(sysfs "$newdev" partition)" = "$NEW_NUM" ] || die "the partitions changed since the switch"
  ! findmnt -S "$olddev" >/dev/null || die "$olddev is mounted"
  [ -z "$(ls -A "/sys/class/block/$(basename "$olddev")/holders")" ] || die "$olddev is in use"
  ns=$(sysfs "$newdev" start); nz=$(sysfs "$newdev" size); os=$(sysfs "$olddev" start)
  [ $((ns + nz)) = "$os" ] || die "the old root does not start right after the new one"
  sfdisk -d "$DISK" > "$NR/root/partitions-before-grow.sfdisk"
  confirm "Deletes $olddev (the old root, $(lsblk -dno SIZE "$olddev" | xargs)) for good and grows $newdev over it." "DELETE $olddev"
  sfdisk -q --no-reread --no-tell-kernel --delete "$DISK" "$OLD_NUM"
  partx --delete --nr "$OLD_NUM" "$DISK"
  echo ',+' | sfdisk -q --no-reread --no-tell-kernel -N "$NEW_NUM" "$DISK"
  partx --update --nr "$NEW_NUM" "$DISK"
  resize2fs "$newdev"
  real && { rm -f /etc/grub.d/42_root-move-old; update-grub >/dev/null 2>&1; }
  log "grow took $((SECONDS - t)) s"; df -h "$NEW_ROOT"
}

cmd_undo() {
  load_state "$OR/$STATE"
  local m="$OR/$FALLBACK" t0=$SECONDS dir=${REL#/}
  [ "$(uuid_of "$(part_of "$OLD_ROOT")")" = "$OLD_UUID" ] || die "run undo on the old system"
  mountpoint -q "$m" || die "$m is not mounted: restart first (the old system mounts it there)"
  [ -d "$m/$dir" ] && [ ! -e "$m/$dir/lost+found" ] && [ ! -e "$m/$dir/$dir" ] && [ ! -e "$m/.root-move-undone" ] \
    || die "$m does not look like a switched partition"
  confirm "Stops the services and puts the data partition back as it was before the switch." UNDO
  STOPPED="" CONTAINERS="" MANUAL=""
  real && stop_units
  ! mountpoint -q "$OR$REL" || umount "$OR$REL"
  ( cd "$m" || exit 1; mkdir .root-move-undone || exit 1
    for e in *; do case "$e" in "$dir"|lost+found|.root-move-undone) ;; *) mv -- "$e" .root-move-undone/ || exit 1 ;; esac; done
    for e in "$dir"/*; do mv -- "$e" . || exit 1; done
    rmdir "$dir" ) || die "undo stopped halfway. Nothing is lost: every entry is in $m, $m/$dir or $m/.root-move-undone; put them back before restarting"
  cp -a "$OR/etc/fstab.before-root-move" "$OR/etc/fstab"
  rm -f "$OR/$STATE"
  real && { rm -f /etc/grub.d/42_root-move; update-grub >/dev/null 2>&1 || true; }
  umount "$m" || die "$m is busy: restart instead (sudo reboot); the old fstab is back and mounts the data at $REL"
  rmdir "$m" 2>/dev/null || true
  mount -o noatime "UUID=$NEW_UUID" "$OR$REL"
  if real; then systemctl start $STOPPED || log "some services did not start: systemctl --failed"; fi
  log "undo done in $((SECONDS - t0)) s. The copied system is in $REL/.root-move-undone; delete it when sure."
}

case "${1:-}" in
  check|copy|switch|verify|finish|grow|undo) "cmd_$1" ;;
  *) sed -n '2,6p' "$0"; die "usage: sudo BOX=<hostname> $0 check|copy|switch|verify|finish|grow|undo" ;;
esac

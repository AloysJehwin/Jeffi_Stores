#!/bin/bash
# Read-only look at the Razer box before the one-model and one-partition work: disks, partitions and what each holds,
# boot entries, what fills the disk, the services that keep data, and every AI model on the box. It writes nothing:
# root-only facts come through `sudo -n` and are skipped when refused (`sudo -v` first in a terminal on the box).
# `--peek` also mounts each unmounted partition read-only (ext4 without journal replay) to list its top folders, and
# unmounts it. The sizes take a few minutes; the founder's own folders appear only inside totals.
#   box-inventory.sh <box hostname> [--peek]
#   from a Mac: ssh razer-gpu 'bash -s' -- <box hostname> < infra/deploy/ai-platform/overlays/razer/host/box-inventory.sh
# Everything runs inside main, called once bash has read the whole script, so no command can eat the rest of it.
set -uo pipefail

sec() { printf '\n== %s\n' "$*"; }
run() { printf '$ %s\n' "$*"; "$@" 2>&1 || echo "(exit $?)"; }
asroot() { if [ "$ROOT" = 1 ]; then run sudo -n "$@"; else printf '$ sudo %s\n(skipped: no passwordless root here)\n' "$*"; fi; }

partitions() {
  local line NAME TYPE FSTYPE MOUNTPOINT dir opts
  while read -r line <&3; do
    eval "$line"
    [ "$TYPE" = part ] && [ -z "$MOUNTPOINT" ] || continue
    echo "-- $NAME (${FSTYPE:-no filesystem})"
    case "$FSTYPE" in
      ntfs) asroot ntfsresize --info --force --no-progress-bar "$NAME" ;;
      ext2|ext3|ext4) asroot dumpe2fs -h "$NAME" ;;
      vfat) asroot fsck.fat -n "$NAME" ;;
      LVM2_member|crypto_LUKS) run lsblk -o NAME,TYPE,FSTYPE,SIZE,MOUNTPOINT "$NAME" ;;
      BitLocker) echo "BitLocker: contents unreadable here" ;;
      '') echo "no filesystem (a Microsoft reserved partition looks like this)" ;;
      *) asroot blkid "$NAME" ;;
    esac
    [ "$PEEK" = 1 ] && [ "$ROOT" = 1 ] && [[ "$FSTYPE" =~ ^(ntfs|ext[234]|vfat|exfat)$ ]] || continue
    dir=$(mktemp -d)
    opts=ro,nosuid,nodev,noexec; [[ "$FSTYPE" == ext* ]] && opts=$opts,noload
    if sudo -n mount -o "$opts" "$NAME" "$dir"; then
      sudo -n sh -c 'cd "$1" && du -xsh -- * 2>/dev/null | sort -h | tail -15; [ -d Users ] && du -xsh -- Users/* 2>/dev/null' _ "$dir"
      sudo -n umount "$dir"
    fi
    rmdir "$dir"
  done 3< <(lsblk -P -p -e7 -o NAME,TYPE,FSTYPE,MOUNTPOINT)
}

main() {
  [ "$(hostname)" = "${1:-}" ] || { echo "Run this on the Razer box, not this machine (expected '${1:-}', this is '$(hostname)')"; exit 1; }
  PEEK=0; [ "${2:-}" = --peek ] && PEEK=1
  ROOT=0; sudo -n true 2>/dev/null && ROOT=1

  sec box
  run hostname
  run uname -sr
  grep -E '^(PRETTY_NAME|VERSION_ID)=' /etc/os-release
  run uptime
  [ -d /sys/firmware/efi ] && echo "boot mode: UEFI" || echo "boot mode: legacy BIOS"
  echo "passwordless root: $([ "$ROOT" = 1 ] && echo yes || echo no)"
  run cat /proc/cmdline
  run tailscale ip -4

  sec disks
  run lsblk -d -e7 -o NAME,SIZE,TYPE,MODEL,TRAN
  sec partitions
  run lsblk -f -e7
  lsblk -e7 -o NAME,SIZE,TYPE,PARTLABEL,PARTTYPENAME,MOUNTPOINTS 2>/dev/null || run lsblk -e7 -o NAME,SIZE,TYPE,PARTLABEL,PARTTYPE,MOUNTPOINT
  for d in $(lsblk -dn -e7 -o NAME,TYPE | awk '$2 == "disk" {print $1}'); do
    sec "partition table and free gaps of /dev/$d"
    asroot sfdisk -l "/dev/$d"
    asroot sfdisk -F "/dev/$d"
  done
  sec fstab
  run cat /etc/fstab
  sec "mounted filesystems"
  run findmnt --real -o TARGET,SOURCE,FSTYPE,SIZE,USED,AVAIL,USE%
  sec swap
  run swapon --show
  sec LVM
  asroot pvs
  asroot lvs

  sec "UEFI boot entries"
  run efibootmgr -v
  sec "EFI system partition"
  run findmnt /boot/efi
  asroot find /boot/efi/EFI -maxdepth 2
  sec GRUB
  run grep -E '^\s*(menuentry|submenu) ' /boot/grub/grub.cfg
  run grep -E '^#?GRUB_(DISABLE_OS_PROBER|DEFAULT|TIMEOUT)=' /etc/default/grub

  sec "unmounted partitions: what each is and how full (read-only tools)"
  partitions

  # The founder's own folders (homes, the rest of /data) count only as totals: never listed one by one.
  sec "what fills the root filesystem (one level; each home is one total)"
  if [ "$ROOT" = 1 ]; then sudo -n du -xh --max-depth=1 / 2>/dev/null | sort -h | tail -15
  else du -xh --max-depth=1 / 2>/dev/null | sort -h | tail -15; echo "(as this user: unreadable folders are missing)"; fi
  sec "homes (one total each)"
  asroot du -xsh /home/* /root
  sec "our data folders (the rest of /data is the founder's own)"
  for d in /data/docker /data/containerd /data/jeffi-runs /data/jeffi-test /var/lib/rancher/k3s /var/lib/docker /var/lib/postgresql /usr/share/ollama/.ollama /var/lib/tailscale /etc/jeffi; do
    [ -e "$d" ] && asroot du -xsh "$d"
  done

  sec "running services and timers"
  run systemctl list-units --type=service --state=running --no-pager --no-legend
  run systemctl list-timers --no-pager --no-legend
  sec "listening ports"
  run ss -ltn
  sec k3s
  run sudo -n kubectl get nodes -o wide
  run sudo -n kubectl get pods -A -o wide
  run sudo -n kubectl get pv,pvc -A
  run sudo -n kubectl -n ai-platform get configmap ai-gateway-config -o jsonpath='{.data}'
  sec docker
  run docker ps -a --format '{{.Names}}\t{{.Image}}\t{{.Status}}'
  run docker system df

  sec "Ollama models"
  run ollama --version
  run ollama list
  run ollama ps
  for m in $(ollama list 2>/dev/null | awk 'NR > 1 {print $1}'); do
    echo "-- $m"
    ollama show "$m" 2>&1 | sed -n '1,/License/p'
  done
  asroot du -sh /usr/share/ollama/.ollama/models
  sec "other model files"
  if [ "$ROOT" = 1 ]; then sudo -n sh -c 'du -xsh /home/*/.cache/huggingface /home/*/.cache/jeffi-mt /home/*/sd-cover /root/.cache/huggingface 2>/dev/null'
  else du -xsh "$HOME"/.cache/huggingface "$HOME"/.cache/jeffi-mt "$HOME"/sd-cover 2>/dev/null; fi
  echo '$ ctr images (name, size)'
  sudo -n ctr -n k8s.io images ls 2>&1 | awk '$1 !~ /^sha256/ {print $1, $4, $5}'
  run docker images --format '{{.Repository}}:{{.Tag}}\t{{.Size}}'
  sec GPU
  run nvidia-smi --query-gpu=name,memory.total,memory.used,driver_version --format=csv
  run nvidia-smi --query-compute-apps=pid,process_name,used_memory --format=csv
  sec "AI services"
  run /usr/local/sbin/ai-gateway-release status
}

main "$@" </dev/null

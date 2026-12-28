#!/usr/bin/env bash
# Rehearses root-move.sh on a disk image laid out like the Razer box (EFI, data, root at the end of the disk):
# check, copy, switch, undo, copy and switch again, verify, finish, grow, then checks what the copy kept.
# Touches nothing but the work dir and one loop device; the image is deleted at the end (KEEP=1 keeps it).
# Usage, on the box: sudo BOX=<hostname> root-move-rehearse.sh /data/<new empty dir>   (writes ~4 GiB)
set -euo pipefail
W=${1:?usage: root-move-rehearse.sh <new empty dir>}
HERE=$(cd "$(dirname "$0")" && pwd)
M="$HERE/root-move.sh"
[ "$(id -u)" = 0 ] || { echo "run it with sudo" >&2; exit 1; }
for t in sfdisk losetup partx mkfs.ext4 mkfs.vfat rsync setfacl getfacl setcap getcap python3 e2fsck unshare; do
  command -v "$t" >/dev/null || { echo "missing $t" >&2; exit 1; }
done
mkdir -p "$W"; W=$(cd "$W" && pwd); [ -z "$(ls -A "$W")" ] || { echo "$W is not empty" >&2; exit 1; }
IMG=$W/disk.img LOOP="" FAIL=0 T0=$SECONDS
cleanup() {
  cd /
  for m in $(findmnt -rno TARGET | awk -v w="$W/" 'index($0, w) == 1' | sort -r); do umount -l "$m"; done
  [ -z "$LOOP" ] || losetup -d "$LOOP"
  [ -n "${KEEP:-}" ] || rm -rf --one-file-system "$W"
}
trap cleanup EXIT
step() { printf '\n== %s\n' "$*"; }
check() { if eval "$2" >/dev/null 2>&1; then echo "PASS  $1"; else echo "FAIL  $1"; FAIL=1; fi; }
ours() { [ "$(losetup -n -O BACK-FILE "$LOOP")" = "$IMG" ] || { echo "$LOOP is not backed by $IMG" >&2; exit 1; }; }
listing() { (cd "$1" && find . -xdev -mindepth 1 ! -path './lost+found*' ! -path './.root-move-undone*' -printf '%P %y %s %n %m %U\n' | sort); }
xattr_is() { python3 -c 'import os, sys; sys.exit(os.getxattr(sys.argv[1], sys.argv[2]) != sys.argv[3].encode())' "$@"; }

step "an image like the box: EFI, data, root at the end"
truncate -s 112G "$IMG"
sfdisk -q "$IMG" <<EOF
label: gpt
${IMG}1 : start=131072, size=204800, type=C12A7328-F81F-11D2-BA4B-00A0C93EC93B
${IMG}3 : start=335872, size=16777216, type=0FC63DAF-8483-4772-8E79-3D69D8477DE4, name=data
${IMG}4 : start=17113088, size=209715200, type=EBD0A0A2-B9E5-4433-87C0-68B6B72699C7
EOF
LOOP=$(losetup -f --show -P "$IMG"); udevadm settle; ours
[ -b "${LOOP}p1" ] && [ -b "${LOOP}p3" ] && [ -b "${LOOP}p4" ] && [ ! -e "${LOOP}p2" ] || { echo "unexpected partitions on $LOOP" >&2; exit 1; }
echo "image $IMG on $LOOP"
ours; mkfs.vfat -n EFI "${LOOP}p1" >/dev/null; mkfs.ext4 -q -L data "${LOOP}p3"; mkfs.ext4 -q "${LOOP}p4"; udevadm settle
U1=$(blkid -s UUID -o value "${LOOP}p1"); U3=$(blkid -s UUID -o value "${LOOP}p3"); U4=$(blkid -s UUID -o value "${LOOP}p4")
R=$W/root N=$W/new O=$W/old
mount_old() { mkdir -p "$R"; mount "${LOOP}p4" "$R"; mkdir -p "$R/data" "$R/boot/efi"; mount "${LOOP}p3" "$R/data"; mount "${LOOP}p1" "$R/boot/efi"; }
mount_old

step "an old root with the traps"
cd "$R"
mkdir -p usr/bin usr/lib usr/sbin usr/share etc root home/u var/lib/postgresql/16/main var/lib/rancher/k3s/server/db var/lib/overlay/opaque var/log tmp proc sys dev run mnt boot/grub
ln -s usr/bin bin; ln -s usr/lib lib; ln -s usr/sbin sbin; chmod 1777 tmp; chmod 700 root
cp -a /usr/share/doc usr/share/
head -c 300M /dev/urandom > var/lib/rancher/k3s/server/db/state.db; head -c 1G /dev/urandom > home/u/big.bin
printf '%s\n' "UUID=$U4 / ext4 errors=remount-ro 0 1" "UUID=$U1 /boot/efi vfat umask=0077 0 1" \
  "/swapfile none swap sw 0 0" "UUID=$U3 /data ext4 defaults,noatime,nofail 0 2" > etc/fstab
echo box > etc/hostname; touch boot/vmlinuz-6.8.0-1-generic boot/initrd.img-6.8.0-1-generic
fallocate -l 64M swapfile; chmod 600 swapfile; mkswap swapfile >/dev/null
echo x > home/u/a; ln home/u/a home/u/b; ln home/u/a usr/bin/a-link
truncate -s 2G var/lib/sparse.img; dd if=/dev/urandom of=var/lib/sparse.img bs=1M count=1 seek=1024 conv=notrunc status=none
echo acl > home/u/acl; setfacl -m u:1000:r home/u/acl
echo x > home/u/xattr; python3 -c 'import os; os.setxattr("home/u/xattr", "user.root-move", b"kept")'
cp /usr/bin/ping usr/bin/ping-copy; setcap cap_net_raw+ep usr/bin/ping-copy
cp /usr/bin/true usr/bin/suid; chmod 4755 usr/bin/suid
mkfifo var/lib/fifo; python3 -c 'import socket; socket.socket(socket.AF_UNIX).bind("var/lib/sock")'; mknod dev/null-copy c 1 3
mknod var/lib/overlay/whiteout c 0 0; python3 -c 'import os; os.setxattr("var/lib/overlay/opaque", "trusted.overlay.opaque", b"y")'
chown 999:999 var/lib/postgresql/16/main; echo 16 > var/lib/postgresql/16/main/PG_VERSION
echo immutable > etc/immutable; chattr +i etc/immutable; echo junk > tmp/junk
mkdir -p boot/efi/EFI/ubuntu; printf "search.fs_uuid %s root\nset prefix=(\$root)'/boot/grub'\nconfigfile \$prefix/grub.cfg\n" "$U4" > boot/efi/EFI/ubuntu/grub.cfg
D=$R/data
mkdir -p "$D/docker/volumes/v1" "$D/containerd" "$D/jeffi-runs/pg" "$D/gemma4" "$D/.pnpm-store"
cp -a /usr/share/doc/bash "$D/oss3"; echo pg > "$D/jeffi-runs/pg/PG_VERSION"; ln "$D/jeffi-runs/pg/PG_VERSION" "$D/jeffi-runs/pg/hard"
head -c 50M /dev/urandom > "$D/gemma4/weights.bin"; echo v > "$D/docker/volumes/v1/x"
listing "$D" > "$W/data-before.txt"; cd "$W"

export REHEARSAL=$W BOX="${BOX:-}" OLD_ROOT=$R DATA=$R/data NEW_ROOT=$N ESP=$N/boot/efi
step "check refuses files hidden under /data"
umount "$R/data"; touch "$R/data/hidden"; mount "${LOOP}p3" "$R/data"
check "check refuses" '! "$M" check'
umount "$R/data"; rm "$R/data/hidden"; mount "${LOOP}p3" "$R/data"

step check; "$M" check
step "copy, services running"; "$M" copy
echo changed >> "$R/etc/hostname"; echo new > "$R/home/u/new-file"; rm "$R/home/u/b"; ln "$R/home/u/a" "$R/home/u/b2"
step switch; CONFIRM=MOVE "$M" switch
check "check refuses after the switch" '! "$M" check'

step "the old system starts again (fallback) and undoes the switch"
umount "$R/boot/efi" "$R/data" "$R"; mkdir -p "$O"; mount "${LOOP}p4" "$O"
check "old fstab mounts the moved root" 'grep "^UUID=$U3 /mnt/newroot ext4" "$O/etc/fstab" && grep "^/mnt/newroot/data /data none bind" "$O/etc/fstab"'
mount "${LOOP}p3" "$O/mnt/newroot"; mount --bind "$O/mnt/newroot/data" "$O/data"
check "the old system sees its data at /data" 'listing "$O/data" | cmp -s - "$W/data-before.txt"'
OLD_ROOT=$O DATA=$O/data CONFIRM=UNDO "$M" undo
check "undo: data partition as before" 'listing "$O/data" | cmp -s - "$W/data-before.txt"'
check "undo: old fstab back" 'grep "^UUID=$U3 /data ext4" "$O/etc/fstab"'
rm -rf --one-file-system "$O/data/.root-move-undone"; umount "$O/data" "$O"; mount_old

step "copy and switch again"; "$M" copy; CONFIRM=MOVE "$M" switch
umount "$R/boot/efi" "$R/data" "$R"
step "restart, as far as an image can: the moved root comes up"
mkdir -p "$N" "$O"; mount "${LOOP}p3" "$N"; mount "${LOOP}p1" "$N/boot/efi"; mount -o ro "${LOOP}p4" "$O"
"$M" verify
check "nothing differs from the old root" '[ -z "$(rsync -aHAXSx --numeric-ids --delete -n -i --exclude=/swapfile --exclude="/tmp/*" --exclude=/lost+found \
  --exclude=/data/ --exclude=/boot/efi/ --exclude="/etc/fstab*" --exclude=/etc/root-move.state --exclude=/mnt/newroot/ "$O/" "$N/" | grep -v "^\.d")" ]'
check "hard links kept" '[ "$(stat -c %i "$N/home/u/a")" = "$(stat -c %i "$N/usr/bin/a-link")" ] && [ "$(stat -c %h "$N/home/u/a")" = 3 ] && [ ! -e "$N/home/u/b" ]'
check "ACL kept" 'getfacl -cpn "$N/home/u/acl" | grep "^user:1000:r--"'
check "xattr kept" 'xattr_is "$N/home/u/xattr" user.root-move kept'
check "overlay whiteout and opaque mark kept" '[ "$(stat -c %F:%t:%T "$N/var/lib/overlay/whiteout")" = "character special file:0:0" ] && xattr_is "$N/var/lib/overlay/opaque" trusted.overlay.opaque y'
check "file capability kept" 'getcap "$N/usr/bin/ping-copy" | grep cap_net_raw'
check "setuid kept" '[ -u "$N/usr/bin/suid" ]'
check "sparse file stays sparse" '[ "$(du -k "$N/var/lib/sparse.img" | cut -f1)" -lt 10240 ]'
check "fifo, socket and device node" '[ -p "$N/var/lib/fifo" ] && [ -S "$N/var/lib/sock" ] && [ -c "$N/dev/null-copy" ]'
check "owner ids kept" '[ "$(stat -c %u:%g "$N/var/lib/postgresql/16/main")" = 999:999 ]'
check "/tmp empty, mode 1777" '[ "$(stat -c %a "$N/tmp")" = 1777 ] && [ -z "$(ls -A "$N/tmp")" ]'
check "last changes in" 'grep changed "$N/etc/hostname" && [ -f "$N/home/u/new-file" ] && [ -f "$N/home/u/b2" ]'
check "data folder as before" 'listing "$N/data" | cmp -s - "$W/data-before.txt"'
check "new fstab: root on the data partition, no /data line" 'grep "^UUID=$U3 / ext4" "$N/etc/fstab" && ! grep "^UUID=$U3 /data" "$N/etc/fstab"'
check "swap file made" '[ "$(blkid -p -s TYPE -o value "$N/swapfile")" = swap ] && [ "$(stat -c %a "$N/swapfile")" = 600 ]'
echo "KNOWN immutable flag (rsync does not copy it): old $(lsattr "$O/etc/immutable" | cut -d' ' -f1), new $(lsattr "$N/etc/immutable" | cut -d' ' -f1)"
umount "$O"

step finish; CONFIRM=BOOT "$M" finish
check "the boot stub starts the moved root" 'grep "$U3" "$N/boot/efi/EFI/ubuntu/grub.cfg" && ! grep "$U4" "$N/boot/efi/EFI/ubuntu/grub.cfg"'
step grow; ours; CONFIRM="DELETE ${LOOP}p4" "$M" grow
check "EFI and the root are the only partitions" '[ "$(lsblk -nro NAME "$LOOP" | tail -n +2 | xargs)" = "$(basename "$LOOP")p1 $(basename "$LOOP")p3" ]'
check "partition table valid" 'sfdisk -V "$LOOP"'
check "the root grew past 100 GiB online" '[ "$(df -BG --output=size "$N" | tail -1 | tr -dc 0-9)" -gt 100 ]'
check "EFI partition intact" '[ -f "$N/boot/efi/EFI/ubuntu/grub.cfg" ]'
check "data still there" 'listing "$N/data" | cmp -s - "$W/data-before.txt"'
umount "$N/boot/efi" "$N"
check "file system clean" 'e2fsck -fn "${LOOP}p3"'
step "done in $((SECONDS - T0)) s: $([ "$FAIL" = 0 ] && echo all passed || echo FAILURES)"
exit "$FAIL"

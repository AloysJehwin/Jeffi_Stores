# Razer box: two models, one partition

Wishes of 28 Dec 2026: the box keeps one small Gemma for the app plus the founder's own model, and its system disk
holds Ubuntu alone, in one partition beside the EFI system partition (which stays: the computer cannot start without
it). This page is the procedure. The exact lists come from the read-only look, and nothing below runs before the
founder's yes to them.

Every block starts with a guard that closes the shell on any machine but the box. In the box's terminal, set the
expected name once: `export BOX=<box hostname>` (in the private notes).

## 1. Read-only look

From a Mac with Tailscale up:

```bash
ssh razer-gpu 'bash -s' -- <box hostname> < ai-platform/deploy/overlays/razer/host/box-inventory.sh > razer-look.txt
```

It writes nothing. Facts that need root are skipped when the login has none. For the full picture, run it in a
terminal on the box after `sudo -v`, adding `--peek` to list each other partition's top folders (mounted read-only,
then unmounted). From it, write two lists: Ollama models (keep or remove) and partitions (device, size, filesystem,
what it holds, keep or remove).

## 2. Models, in this order

1. Release the gateway with `OLLAMA_MODEL` (one model for every razer call). Until then live still asks for the old
   models, and removing them breaks the Razer reserve.
2. The box's own gateway copy, which local dev calls, keeps its own ConfigMap. `ai-gateway-release gateway <sha>`
   rebuilds it, and it then runs the default model (another one:
   `sudo kubectl -n ai-platform set env deploy/ai-gateway OLLAMA_MODEL=<model>`). Or retire it with
   `ai-gateway-release retire-gateway` once local dev no longer uses it.
3. Add every name from the look's `ollama list` to `RETIRED_RAZER_MODELS` (`ai-platform/gateway/src/config.ts`) and
   release, so a store whose saved choice is a removed model gets the one model instead of an error.
4. Remove the models on the list. The founder's own model is not on it.

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
ollama list
ollama rm <model> <model>
ollama list && sudo du -sh /usr/share/ollama/.ollama/models
```

Search vectors (`nomic-embed-text`) stay unless the founder moves them to Azure:

1. The gateway lists an Azure embeddings deployment (`/v1/providers`).
2. Choose Azure for embeddings in the controller's provider settings, and set `AI_EMBED_PROVIDER=azure` in the
   gateway's secret in both clouds (the answer cache follows it).
3. Re-embed every store (`npx tsx scripts/backfill-tenant-embeddings.ts --all --force`, then `--flagship --force`)
   and the platform index on the box (`EMBED_PROVIDER=azure node scripts/embed-everything.mjs`, with its
   `RAZER_PG_*` settings).
4. Only then `ollama rm nomic-embed-text`.

Searches find only vectors of the current model, so results thin out from step 2 until step 3 is done: run them
together, in a quiet hour.

## 3. Which partition way

| The look shows | Way | Box offline |
|---|---|---|
| The partitions to remove sit right after Ubuntu's on the same disk | delete them, grow Ubuntu's partition and filesystem while it runs (5) | one restart |
| They sit before it (the other system was installed first) | move and grow from a live USB with GParted (6) | hours |
| Ubuntu is on LVM | grow the LVM partition, or add the freed space to its volume group (7) | one restart |
| Ubuntu's partition is encrypted (LUKS) | stop and ask: the steps differ | |
| A second disk (such as `/data`) | leave it as one partition; joining two disks into one filesystem loses everything when either fails | none |

## 4. Back up first

Lost for good: everything on the partitions on the list (the other system, its recovery partition, any files the
look's `--peek` shows) and their boot entries. Ubuntu's files stay, but a resize cut short by power or a disk error
can lose them too, so:

- A full image of the system disk to an external drive (Clonezilla, device-image, booted from a USB stick), right
  before. It is the way back, and needs a drive as big as the used space.
- Recommended as well, for single files: a copy of what lives only here, with the services stopped. The box's
  Postgres (`jeffi_replica`, the platform's search index) goes in it: stop it with the others if the look shows it
  as a service, or `pg_dumpall` it to the drive first.

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
sudo systemctl stop k3s docker ollama razer-sd               # and postgresql, if it is a service here
sudo /usr/local/bin/k3s-killall.sh                            # k3s leaves its pods running when only the service stops
sudo tar -cpzf /media/$USER/<drive>/razer-data-$(date +%F).tgz /etc /home /var/lib/rancher/k3s /var/lib/tailscale <data folders from the look>
sudo systemctl start ollama razer-sd docker k3s              # and postgresql
```

While the box is offline, live text and vision go to Claude and Azure, `/v1/ocr` answers 503 (KYB uploads wait for a
reviewer), pictures go to the cloud providers, the platform's search index on the box is unreachable, and the test
store and the box's gateway copy are down.

## 5. Partitions after Ubuntu's

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
sudo parted /dev/<disk> unit GiB print free                  # the numbers again, against the list
grep -v '^#' /etc/fstab                                       # a line naming a partition on the list goes (sudoedit /etc/fstab), or the next start waits for it
sudo parted /dev/<disk> rm <number>                           # once per partition on the list, nothing else
sudo partprobe /dev/<disk>
sudo apt install -y cloud-guest-utils                         # growpart
sudo growpart /dev/<disk> <Ubuntu's number>
sudo resize2fs /dev/<Ubuntu's partition>
df -h /
```

A swap partition on the list: before deleting it, `sudo swapoff` it, drop its fstab line, and unless `/swap.img`
exists already make one (`sudo fallocate -l 16G /swap.img && sudo chmod 600 /swap.img && sudo mkswap /swap.img`, a
line `/swap.img none swap sw 0 0` in fstab, `sudo swapon -a`).

## 6. Partitions before Ubuntu's

Boot an Ubuntu live USB, open GParted, delete the partitions on the list, drag Ubuntu's partition over the freed
space (start, then end), apply, and wait: every used block is copied. Restart without the stick. Ubuntu's UUID does
not change, so fstab and GRUB still find it.

## 7. Ubuntu on LVM

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
# Freed space right after the LVM partition (deleted as in 5): one partition again.
sudo growpart /dev/<disk> <LVM partition's number> && sudo pvresize /dev/<LVM partition>
# Elsewhere on the disk: each freed partition joins the volume group instead (one filesystem, two partitions).
sudo wipefs -a /dev/<freed partition> && sudo pvcreate /dev/<freed partition> && sudo vgextend <volume group> /dev/<freed partition>
# Either way:
sudo lvextend -r -l +100%FREE /dev/<volume group>/<root volume>
```

## 8. Boot entries of other systems

Before or after 5 to 7. The EFI partition mounted at `/boot/efi` stays; a second EFI partition, if the look shows one,
goes with the other system.

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
sudo efibootmgr                                               # note each other system's number, e.g. Windows Boot Manager
sudo efibootmgr -b <number> -B                                # only those; "ubuntu" stays
sudo tar -czf /root/esp-$(date +%F).tgz -C /boot/efi .
sudo rm -r /boot/efi/EFI/Microsoft                            # its loader; EFI/ubuntu and EFI/BOOT stay
sudo update-grub                                              # drops menu entries of systems that are gone
```

## 9. After the restart

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
lsblk -e7 -o NAME,SIZE,FSTYPE,MOUNTPOINTS && df -h / && efibootmgr
systemctl is-active k3s ollama razer-sd tailscaled docker
systemctl list-timers --no-pager | grep -E 'k3s-ip-guard|ollama-gpu-guard'
sudo kubectl get nodes && sudo kubectl get pods -A | grep -v -E 'Running|Completed'
ai-gateway-release status                                     # document reader, translation, Ollama, image server, gateway copy
ollama list
```

Then, from a Mac, the live gateway sees the box again (its razer backends answer):

```bash
kubectl --kubeconfig ~/.kube/jeffi-azure.yaml -n jeffi exec deploy/jeffi-stores-ai-gateway-service -- node -e "fetch('http://localhost:8080/healthz').then(r => r.text()).then(console.log)"
```

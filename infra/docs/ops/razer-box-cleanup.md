# Razer box: two models, one partition

Wishes of 28 Dec 2026: the box keeps the one Gemma the app uses plus the founder's own ("liberated") model, and its
disk becomes one partition with Ubuntu as the only system, beside the EFI system partition (the computer can't start
without it). The read-only look of 28–29 Dec found what is below. Nothing here runs before the founder's yes to it.

Every block starts with a guard that stops on any machine but the box. In the box's terminal, set the expected name
once: `export BOX=<box hostname>` (in the private notes).

## 1. What the box holds

One NVMe disk of 953.9 GB: GPT, UEFI, one boot entry (`ubuntu`). Ubuntu 22.04, kernel 6.8.0-149 running; 6.8.0-163
and its NVIDIA modules installed on 25 Dec, first started at the next boot. Graphics card: 12 GB.

| Where on the disk | Size | What |
|---|---|---|
| start | 19 GiB | unused, left by a removed system |
| partition 1 | 100 MiB | EFI system partition (`/boot/efi`): stays |
| partition 3 | 733 GiB | ext4, `/data`: Docker, containerd, the test store and runner, the founder's own folders, a video trial. 384 GiB used (29 Dec) |
| partition 4 | 200.8 GiB | ext4, `/`: Ubuntu with `/home`, k3s, Postgres and the Ollama models. 164 GiB used (88 %) |
| end | 1 GiB | unused |

No other system is left: no other partition, no other boot entry. A few Windows leftovers sit in the EFI partition
(the top-level `Boot` and `System Volume Information` folders, 26 MB in all), and a link `/mnt/windows` → `/data`;
removing them is optional (3.9).

Not part of this clean-up: the founder's own folders, and the video trial (`/data/comfy-trial`, Docker containers
`comfy-trial-…`), which goes with its own command.

Ollama models (one loaded at a time):

| Model | On disk | Can do | Calls in the 7 days to 28 Dec | Then |
|---|---|---|---|---|
| `gemma4:12b` | 7.6 GB | text, pictures, tools | a few | the app's one model (`RAZER_MODEL`) |
| `huihui_ai/gemma-4-abliterated:12b`, `gemma4-abliterated-64k:12b` | 7.6 GB once (same weights) | the same | the founder's own | stays |
| `gemma4-64k:12b` | nothing extra (`gemma4:12b`'s weights, longer context) | the same | none | stays |
| `qwen2.5vl:7b` | 6.0 GB | text, pictures | never loaded, named nowhere in the code | remove |
| `qwen2.5:7b` | 4.7 GB | text, tools | a job of the founder's own on the box; named in the box's gateway copy's settings (no calls) | remove once nothing names it |
| `gemma3:4b` | 3.3 GB | text, pictures | live's AI health check every 5 minutes; a job of the founder's own on the box | remove once nothing names it |
| `nomic-embed-text` | 274 MB | search vectors only | none, but every stored search vector is its | stays while vectors are made on the box |

Removing the three frees 14 GB.

`gemma4:12b` against `gemma3:4b` on the box, 29 Dec, with the gateway's request (8k context, `think: false`), one
model on the card at a time:

| Job | `gemma3:4b` (until now) | `gemma4:12b` |
|---|---|---|
| Sort a reply into a label (`fast`, 6 tokens out) | 0.4 s | 0.4–0.5 s |
| Translate two chat messages (`fast`, JSON, about 110 tokens) | 1.1 s | 2.9 s |
| Write a shop e-mail (`email`, JSON, about 250 tokens) | 1.7 s | 6.0–6.3 s |
| Writing speed | about 110 tokens/s | about 45 tokens/s |
| On the card | 4.1 GB | 8.6 GB |

Loading `gemma4:12b` again after it was pushed out (by another model, or after five idle minutes) adds about 7 s.
None of this is too slow for someone waiting, and the box answers only when a call falls back from Claude (or for a
store that puts it first). Long answers take about 2.5 times as long as before. The longest a caller allows, 4,000
tokens for a batch of chat translations, takes about 95 s, within the gateway's 120 s for Ollama.

Document reading (PaddleOCR, on the CPU) doesn't notice: 0.5 s for a line of text, 0.3 s while `gemma4:12b` wrote an
e-mail. The picture server does. SDXL-Turbo needs about 6 GB on the card while it draws, so next to `gemma4:12b` it
answered "GPU out of memory" (next to `gemma3:4b` it should fit). After the release, the live health check keeps
`gemma4:12b` loaded nearly all the time, so the box can't draw at all and the gateway moves on to the next image
provider. That out-of-memory error also left half the picture model on the card: from then on every drawing answered
500 while `/health` still said ok, until `sudo systemctl restart razer-sd`.

## 2. Models, in this order

1. Release the gateway. Every razer text and picture call then runs `RAZER_MODEL` (`gemma4:12b`, in
   `ai-gateway-service/gateway/src/config.ts`), whatever the hint, the request or a store's saved choice names. Calls send
   `think: false`: a warm reply takes about 0.4 s, loading the model after five idle minutes about 7 s (the health
   check allows 60 s).
2. The live gateway's start log: a line `... no longer read: razer runs gemma4:12b` names old per-hint settings still
   set in its secret. Remove them there.
3. The box's gateway copy (local dev) keeps its own ConfigMap, which still sets the old per-hint models. Rebuild it
   from the released commit and drop those keys:

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
ai-gateway-release gateway <released sha>
for k in OLLAMA_AGENT_MODEL OLLAMA_SQL_MODEL OLLAMA_COPY_MODEL OLLAMA_EMAIL_MODEL OLLAMA_FAST_MODEL OLLAMA_ENRICH_MODEL OLLAMA_VISION_MODEL; do
  sudo kubectl -n ai-platform patch configmap ai-gateway-config --type json -p "[{\"op\":\"remove\",\"path\":\"/data/$k\"}]"
done   # a key that isn't there only prints an error
sudo kubectl -n ai-platform rollout restart deploy/ai-gateway
```

4. After a day of live calls on `gemma4:12b` without errors, remove the models. `qwen2.5:7b` and `gemma3:4b` only once
   no job of your own on the box names them:

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
ollama rm qwen2.5vl:7b
ollama rm qwen2.5:7b gemma3:4b
ollama list
```

Search vectors (`nomic-embed-text`) stay unless the founder moves them to Azure:

1. The gateway lists an Azure embeddings deployment (`/v1/providers`).
2. Choose Azure for embeddings in the controller's provider settings, and set `AI_EMBED_PROVIDER=azure` in the
   gateway's secret in both clouds (the answer cache follows it).
3. Re-embed every store (`npx tsx infra/scripts/backfill-tenant-embeddings.ts --all --force`, then `--flagship --force`)
   and the platform index on the box (`EMBED_PROVIDER=azure node infra/scripts/embed-everything.mjs`, with its
   `RAZER_PG_*` settings).
4. Only then `ollama rm nomic-embed-text`.

Searches find only vectors of the current model, so results thin out from step 2 until step 3 is done: run them
together, in a quiet hour.

## 3. One partition

### 3.1 The way

A partition grows only toward its end, and `/data` (partition 3) lies before Ubuntu's (partition 4). So Ubuntu moves
into partition 3:

1. Copy the running system into a folder on partition 3, with everything running.
2. In a short window: stop the services, copy the last changes, rename `/data`'s contents into a folder `data` on the
   same partition, make partition 3 the root, restart. Renames move nothing on disk: nothing of `/data` is copied.
3. Once it has run well for some days: delete partition 4 and grow partition 3 to the end of the disk, while it runs.

No reinstall, no USB stick, one restart (two with `finish`). Until step 3 the old system stays as it was, and it
starts again by itself if the new one doesn't come up.

`infra/deploy/ai-platform/overlays/razer/host/root-move.sh` does it in phases: `check`, `copy`, `switch`, `verify`,
`finish`, `grow`, and `undo`, the way back. It finds the partitions and UUIDs itself, checks before it changes
anything, and asks for a typed word before each step that changes the disk or the boot.

### 3.2 What is lost

- At `grow`, and only then: partition 4, the old root. By then it is an old copy of a system that runs from
  partition 3.
- Not used: the 19 GiB at the start of the disk. Using them means moving all of `/data`, with the box offline for
  hours, for 2 % more space.
- Everything else stays. `/data`'s files are only renamed.

### 3.3 Rehearsal

`root-move-rehearse.sh` runs every phase on a 112 GB disk image laid out like the box (EFI, data, root at the end),
with the traps planted: hard links, ACLs, extended attributes, a file capability, setuid, a sparse file, a fifo, a
socket, device nodes, an overlay whiteout and opaque mark, a folder of another owner, a swap file, files hidden under
`/data`, `/tmp` contents and an immutable file. On the box, 29 Dec 2026, all 31 checks passed: `check` refusing
files hidden under `/data` and a second run after a switch, copy, switch, the old system starting again with its
data at `/data`, undo, the switch again, verify, finish (the EFI stub), grow (partition 4 deleted, partition 3 grown
online, file system clean). To run it again: `sudo BOX=$BOX ./root-move-rehearse.sh /data/<new empty folder>`
(writes about 4 GiB, deletes it at the end).

- `check` on the box itself passed the same day: 163 GiB and 1.62 million files to copy, 306 GiB free on `/data`,
  nothing hidden under it. The checks `verify` makes after the restart all pass on the running system now, so a
  failure after the move points at the move.
- Known loss: rsync can't copy the immutable flag. The box has no immutable or append-only file in its system
  folders (`/home` not checked).
- Found by the rehearsal and fixed before any real run: Ubuntu 22.04's `mkswap` has no `-q`.
- An image can't show the restart. The boot chain: the EFI stub, the old root's GRUB menu, the one-time entry, the
  moved root's own GRUB menu, its kernel line with the moved root's UUID. `grub-reboot` makes the entry one-time:
  GRUB clears it when it uses it, so a failed start and a power cycle come back on the old root.

### 3.4 Before the window

- Restart once on the old system: kernel 6.8.0-163 (installed 25 Dec with its NVIDIA modules) has never started.
  After that restart `nvidia-smi` must show the card and `ollama ps` a model at "100% GPU". Then the first start of
  the moved root isn't also the first start of a new kernel.
- Finish or pause the video trial with its own command: the window stops Docker, and its containers come back only if
  Docker starts them by itself.
- `check` measures the room again: the copy needs about 165 GiB free on `/data`, and new downloads there count
  against it.
- Back up what can't be lost, as always. The move copies the system and keeps the old one until `grow`; it never
  copies or deletes anything in `/data`, it renames there.
- Pick a quiet hour, outside your own scheduled jobs on the box. Close your own programs and log out of the desktop:
  they write to `/home`, and what they write during the window stays behind on the old root.
- Put this repository on the box and run the script from it, inside `tmux`, so a dropped SSH connection doesn't stop
  a phase halfway.

### 3.5 Commands

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
cd <repository>/ai-platform/deploy/overlays/razer/host
tmux new -s move
sudo BOX=$BOX ./root-move.sh check       # reads only: room, files hidden under /data, kernels, swap
sudo BOX=$BOX ./root-move.sh copy        # services keep running; can be repeated
```

The window. Meanwhile live text and vision go to Claude and Azure, `/v1/ocr` answers 503 (KYB waits for a reviewer),
pictures go to the cloud, and the test store and the box's gateway copy are down.

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
sudo BOX=$BOX ./root-move.sh switch      # type MOVE: stops k3s, Docker, Ollama, the image server, Postgres, cron, every timer
sudo reboot
```

After the restart (it waits up to 5 minutes for each service):

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
sudo BOX=$BOX ./root-move.sh verify
sudo BOX=$BOX ./root-move.sh finish      # type BOOT: the EFI stub starts the moved root from now on
sudo reboot
sudo BOX=$BOX ./root-move.sh verify
```

Run `finish` soon after the first `verify`: until then every restart starts the old system again.

Days later, when nothing points back:

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
sudo BOX=$BOX ./root-move.sh grow        # type DELETE /dev/nvme0n1p4: deletes the old root, grows / over it
df -h /                                  # about 920 GB
```

### 3.6 Times

Measured on the box on 29 Dec, with everything running: copying `/usr` without the models (264,000 files, 12.9 GB)
took 42 s, and a second pass with nothing to copy 3 s. A 3.2 GB model file took 7 s. Reading the root without
`/home` (356,000 files) took 8 s. The root holds 1.62 million files in all.

| Phase | Box | Time |
|---|---|---|
| check | up | under a minute |
| copy (158 GB, 1.6 million files) | up | about 10 minutes, up to 20 if `/home` reads slowly |
| switch | services stopped | 3–5 minutes: stopping, the last pass (a minute or two), a pass by content over `/var/lib`, `/etc` and `/root` (11 GB, under a minute), the boot loader |
| restart and verify | offline, then starting | 3–5 minutes |
| finish and restart | one more restart | 2–3 minutes |
| grow | up | seconds (the rehearsal grew 100 GiB online in under a second); the file system initialises the new space in the background afterwards |

So the services are down for about 10 minutes, and once more for a restart at `finish`.

### 3.7 The way back

| Where it stops | What to do |
|---|---|
| `copy` | nothing changed outside `/data/.root-move`. To give up: `sudo rm -rf --one-file-system /data/.root-move` |
| `switch`, before "layout swapped" | nothing changed but the stopped services: restart |
| `switch`, after "layout swapped" | restart: the old system comes up with the data at `/data` (the moved partition at `/mnt/newroot`), then `undo` |
| the moved root doesn't come up | switch the box off and on: the old system starts; then `undo`, and later `copy` and `switch` again (the old system has written to its own root since) |
| `verify` fails | fix it, or restart: the old system starts (until `finish`); then `undo` |
| after `finish` | the boot menu (Esc while it starts) has "Ubuntu, old root (before the move)"; `/root/esp-before-root-move.tar` holds the old EFI stub |
| after `grow` | no way back to the old root: it is gone |

`undo` runs on the old system: it puts `/data`'s contents back at the top of partition 3, moves the copied system
into `/data/.root-move-undone` (delete it when sure) and restores the old fstab and boot menu.

### 3.8 Traps, and how the script meets them

| Trap | How |
|---|---|
| Docker and containerd keep their data in `/data` | not copied: renamed in place, the paths (`/data/docker`, `/data/containerd`) stay |
| k3s, Docker, containerd running during the copy | the last pass runs after they stop (and after `k3s-killall.sh`); the switch refuses while anything is mounted below `/data` |
| k3s state and its local volumes (`/var/lib/rancher/k3s/storage`) | copied with the root, same paths |
| Postgres on the root | stopped, copied, then copied again by content |
| Mounts below `/` (`/proc`, snaps, pod volumes, `/data`, `/boot/efi`) | the copy reads a second view of `/` without them |
| Files hidden under the `/data` mount point | `check` refuses |
| Swap file | not copied: a new one is made on the moved root |
| File capabilities, ACLs, extended attributes, hard links, sparse files, device nodes, overlay whiteouts, owners | `rsync -aHAXS --numeric-ids`, each checked in the rehearsal |
| The immutable flag | rsync can't copy it; the system folders have none |
| UUIDs | the moved root keeps partition 3's UUID; its fstab and GRUB menu are rewritten (GRUB by `update-grub` inside the moved root); the EFI stub at `finish`; nothing else in `/etc` names a UUID |
| initramfs | holds no root UUID (no resume, encryption or RAID); the kernel line names the root, so it stays as copied |
| A failed start | a one-time GRUB entry: a power cycle comes back on the old root |
| Two kernels | restart once before the window |
| Containers Docker doesn't start by itself (no restart policy: the test runner's database and Redis) | `check` and `verify` name them; start them again if still needed |
| A dropped SSH connection | `tmux` |
| Timers and scheduled jobs | stopped in the window; started again by the restart |

### 3.9 Optional: Windows leftovers

```bash
[ "$(hostname)" = "${BOX:-unset}" ] || { echo "Run this on the Razer box, not this machine"; exit 1; }
sudo tar -czf /root/esp-$(date +%F).tgz -C /boot/efi .
sudo rm -r "/boot/efi/Boot" "/boot/efi/System Volume Information"   # the top-level ones; /boot/efi/EFI stays whole
sudo rm /mnt/windows
```

## 4. Done when

- `ollama list` shows `gemma4:12b`, `gemma4-64k:12b`, the two abliterated names (and `nomic-embed-text` while
  vectors are made on the box).
- `lsblk` shows partition 1 (`/boot/efi`) and partition 3 (`/`), and `df -h /` about 920 GB.
- `sudo BOX=$BOX ./root-move.sh verify` passes, and the live gateway's razer backends answer again.

# Test store

One Enterprise store (`teststore`) with its own controller, on the Razer box, so a change is tried there and not on live.
Docker Compose runs the same images' code, settings, routes and database steps as live; only the hosts, buckets, vault and
keys differ. Design and limits: [`infra/docs/plans/RAZER_TEST_STORE.md`](../../docs/plans/RAZER_TEST_STORE.md).
A second, German store (`teststore-de`, EUR, Europe/Berlin) shares its platform and is up only while it is tested ([below](#the-store-abroad)).

| File | What it is |
|---|---|
| `setup.sh` | Prepares the box, once; run again to take new copies of the fixed files |
| `test-store.sh` | The box's command (`/usr/local/sbin/test-store`): `release`, or its stages `build`, `db`, `roll`, `finish`; `status`, `mail`, `logs`, `job`, `abroad`, `stop`, `start` |
| `compose.yml` | The services, their networks and memory limits |
| `settings.ts` | Live's renderer output turned into one env file per service, and Traefik's routes |
| `stores.ts` | The two stores' made-up owners, addresses and business details |
| `db.sh`, `store.ts` | The platform database; a store's own database and its registration |
| `provision.ts` | The provisioning engine's own steps on it: business details, settings, owner certificate, go-live, first site |
| `cloud.sh`, `aws.yaml`, `azure.bicep` | The box's AWS role, test buckets and CDN; its Azure identity and test vault |
| `identity.mjs` | Signs the one-hour tokens that role and identity take. No cloud key is stored anywhere |

The pipeline is `.github/workflows/test-store.yml`: the Razer lane, one job per stage, run by pushes to `feat/feature-release` and
by the main pipeline beside AWS and Azure.

## Set up
1. Copy this folder to the box and run `sudo bash setup.sh` there.
2. On a Mac: `bash infra/deploy/test-store/cloud.sh` shows the changes, `--apply` makes them.
3. On the box: `test-store release <full commit>`.
4. For the pipeline: `setup.sh --deploy-key <file.pub>`, the secrets `TEST_STORE_HOST` (`user@tailnet-name`), `TEST_STORE_SSH_KEY` and
   `TEST_STORE_KNOWN_HOST` in the `test-store` environment (only `main` and `feat/feature-release` may use it: start a manual
   run from one of them and name any commit), a Tailscale rule letting `tag:ci` reach the box on SSH only, and the
   repository variable `TEST_STORE` set to `on`.

## Use
Forward port 80, because the apps leave the port out of their redirects. `sudo` is for port 80; the options keep your own
SSH key and known hosts:

```bash
sudo SSH_AUTH_SOCK="$SSH_AUTH_SOCK" ssh -F /dev/null $(ssh -G razer-gpu | awk '/^(user|hostname|port) /{print "-o" $1 "=" $2}') -i ~/.ssh/id_ed25519 -o UserKnownHostsFile="$HOME/.ssh/known_hosts" -o ExitOnForwardFailure=yes -N -L 80:127.0.0.1:13000 -L 13025:127.0.0.1:13025 razer-gpu
```

- Storefront `http://teststore.localhost`, admin `http://admin-teststore.localhost`, business `http://teststore.business.localhost`
- Every email the store sends is at `http://localhost:13025`. Sign in as `owner@example.com`, or as the team's
  `admin@jeffistores.in` (`TEAM` in `settings.ts`, an owner of the store too); the code arrives there, never in a real inbox.
- The admin checks the owner's client certificate as on live. On localhost the box's edge presents it, so the browser needs
  none; that is safe only while the edge is reached over SSH. The first admin sign-in sets up your second factor.
- Scheduled jobs never run by themselves: `test-store job <id>`.
- What a service last wrote: `test-store logs <service> [lines]`.
- Back to the version before: `test-store release <that commit>`. The database changes stay, as on live.
- Every push to `feat/feature-release` is released here. Another branch: Actions → Test store → Run workflow on it, or
  `gh workflow run test-store.yml --ref <branch>`.
- `compose.yml`, `test-store.sh` and `identity.mjs` never change through a release: run `setup.sh` again to take new ones.

## The store abroad
`test-store abroad up` makes or updates `teststore-de` at the current commit, from the images and settings of the last release, and
`test-store abroad down` stops it (its data stays). Take it down after testing: it adds about 2.5 GB to a box that is short of
memory. A release does not touch it; run `up` again to move it on.

- Its storefront, admin and business portal are `teststore-de`, `admin-teststore-de` and `teststore-de.business`, on the box only: live's
  edge passes on none of them. The runner opens them there (`infra/scripts/razer/run.mjs shots … --abroad`).
- Its owner is `owner-de@example.com`; the team owns it too. It starts with no order, so staff can still change its country and
  currency on the controller's store page, to try a third one. The first order, invoice or payment locks both.
- `test-store certificate abroad` gives its owner's certificate, `test-store logs storefront-abroad` a service's output.
- Sign-ups from outside India are open on the box's controller (`INTL_SIGNUPS_ENABLED` in `settings.ts`), whatever live's manifest
  says.

## Address
Live's edge passes `teststore.jeffistores.in` and its sister hosts to the box over Tailscale
(`infra/deploy/k8s/platform/49-test-store.yaml`), and the tailnet lets `tag:server-prod` reach it on 13000. The box is on this address since
2026-12-20, so the `*.localhost` addresses above no longer open; the mailbox does. What moves a box there:

1. On the box, from a copy of this folder: `sudo bash setup.sh --public jeffistores.in`, then `sudo test-store release <commit>`.
   The apps are built for one address, so this builds them again.
2. On a Mac: `ROOT_DOMAIN=jeffistores.in bash infra/deploy/test-store/cloud.sh --apply`, so its pages may upload to the test buckets.
3. The owner's certificate, to import into the browser. The password is printed on the terminal:

```bash
ssh razer-gpu sudo test-store certificate > teststore-owner.p12
```

Then the storefront is `https://teststore.jeffistores.in`, the admin `https://admin-teststore.jeffistores.in`, the business portal
`https://teststore.business.jeffistores.in`, and the platform's controller `https://controller-teststore.jeffistores.in`. The
controller signs in `admin@jeffistores.in`, its administrator, with the same certificate (its code in the mailbox too); the
first sign-in sets up the second factor. A certificate is one member's, so `owner@example.com` has none there. Its route on live's edge goes out with a release of `main`. The mailbox stays on the box:
`ssh -N -L 13025:127.0.0.1:13025 razer-gpu`. Use a private window or another profile: a browser signed in to jeffistores.in
sends those cookies here too.

## Rules
- Made-up data only. Never copy live's or the local database here.
- Only `rzp_test_` keys, typed into the store's own payment settings. No live provider key belongs in the test vault.
- `settings.ts` refuses any bucket, vault or role not named `jeffi-test-*`.

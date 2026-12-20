# Test store on the Razer box

**Status:** proposed 2026-12-20, nothing built.

**Goal:** one permanent Enterprise store (storefront, admin, business portal, messaging, documents) on the Razer box, set up by
hand, updated by GitHub Actions, where a change is tried before the production release is approved. No cloud servers.

## The flow
1. A merge to `main` starts the normal pipeline. Beside it, a separate workflow updates the test store to the same commit.
2. The box builds the images, applies the database changes to the test databases, rolls the apps out and runs the smoke tests.
3. The founder tries the change on the test store.
4. The founder approves `production`, as today.

The same workflow can be run by hand for any commit, to try `feat/feature-release` before it is merged.

## Decisions

| Topic | Choice | Why |
|---|---|---|
| Separation | The box has its own platform database and its own controller. | Store apps read the platform database directly (`packages/store-core/src/lib/tenant-registry/shared.ts`). Sharing live's would mean opening it to a home network, and the live controller would include the store in crons, billing and rollouts. |
| Setup | A script registers the store once (plan `enterprise`, no payment). No provisioning job runs. | `PROVISIONING_PROVIDER` stays unset, so the controller cannot launch a server. Updates use the existing `reconcile-k8s?part=` route through `rollout.sh`. |
| Images | Built on the box from the commit's public tarball. | The release images are arm64 and the box is x86_64. They also contain live's public keys (`NEXT_PUBLIC_*`), and the test store needs test ones. Nothing is stored in ECR. |
| GitHub → box | A GitHub-hosted job joins the tailnet and runs one SSH command that accepts only a commit. | Same shape as `ai-gateway-release`. **Never a self-hosted runner:** the repository is public, so a stranger's pull request could run code on the box. |
| Address | A separate test domain through the box's existing tunnel, behind a login page. | Under `jeffistores.in`, browsers would send live's sign-in cookies to the test store (`COOKIE_DOMAIN`). The login page keeps out strangers and search engines (stores have no site-wide noindex). Only the webhook paths stay open. |
| Data | Made-up products, customers and orders. | Never a copy of live or of the local database, which holds real customers. |
| Files | An S3-compatible file store on the box. | With no bucket set, the code falls back to the **live** bucket (`lib/shared/s3.ts`), so the setup must refuse to start without one. |
| If the box is off | The test update fails by itself. The production release is not blocked. | It is a laptop on home Wi-Fi. |

## Will it fit?
Checked on the box on 2026-12-20: 32 threads, 30 GB of memory (18 GB available), x86_64, sleep turned off.

- **Memory:** the store needs about 2 GB (4 GB at most) with one copy of each app, the small platform beside it about 2.5 GB.
- **Disk:** the system disk is 84% full, and Kubernetes evicted its pods for lack of space on 17 December. The second disk has 521 GB free.
  Kubernetes storage moves there first.
- **Already there:** Traefik, cert-manager and a tunnel.
- **Shared with live:** the box also serves live's OCR and AI pictures. The test store gets a lower priority and fixed limits, and
  images are built one at a time.

## Kept off
`deploy/azure/rehearsal/` already has the safe settings; reuse them, but keep messaging and documents running.

| Risk | How |
|---|---|
| Emails, SMS, WhatsApp | `MAIL_DISABLED`, `SMS_DISABLED`, `WHATSAPP_DISABLED`. messaging-service ignores these, so it gets no provider keys. |
| Payments, couriers | Razorpay test keys only. No live Razorpay, Delhivery or Shiprocket keys: stores fall back to the central ones. |
| Marketplaces, ads, push, calls | No keys. Some have no off switch. |
| Scheduled jobs | Suspended; run one at a time by hand. |
| AI spend | The box's own models only, no paid provider keys. AI quality is therefore not tested here. |

## Work
1. **Make room:** move Kubernetes storage to the second disk and clear the dead pods. OCR and AI pictures stop for a few minutes.
2. **Code:**
   - a Kubernetes backend in `lib/secrets/index.mjs` (today `aws` or `keyvault`)
   - a path-style switch for S3
   - a `razer` lane in `deploy/k8s/db/lib.sh`
   - an overlay `deploy/k8s/overlays/razer-test`
3. **Set up the box:** databases, file store, the store's rows, sample data, an admin sign-in.
4. **Pipeline:** `.github/workflows/test-store.yml` and the box-side script `test-store-release`.
5. **Tests:** `smoke.sh` and `test:post-deploy` exist. Add one that signs in, buys with a test card, and finds the order in the admin panel;
   no test covers that on a deployed store today.

## Needed from the founder
- A test domain (or a name on one already owned).
- One Tailscale rule: the pipeline may reach the box on SSH only.
- Razorpay test keys, typed in by the founder.

## What it will not show
- Creating a store's servers on AWS or Azure. That still needs its own short trial on the cloud concerned.
- The exact release images: same code, different processor and public keys.
- Real payments, deliveries, marketplace listings, CloudFront, or behaviour under heavy traffic.

## Open points
- The business portal's address has two levels (`{slug}.business.{domain}`), which a free tunnel certificate may not cover.
- Whether the applied server size can stay below Enterprise's `large` (`resolveCompute`).

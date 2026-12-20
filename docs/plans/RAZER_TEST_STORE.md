# Test store on the Razer box

**Status:** approved and built 2026-12-20 (`deploy/test-store/`, its README has the commands). The deploy key and the Tailscale
rule are in place; the repository variable `TEST_STORE` switches the pipeline on.

**Goal:** one permanent Enterprise store (storefront, admin, business portal, messaging, documents) on the Razer box, set up by
hand, updated by GitHub Actions, where a change is tried before the production release is approved. No cloud servers.

## The flow
1. A push to `feat/feature-release` runs `test-store.yml`, so a change can be tried before it is merged. Pushes that change only
   docs or the code graph are skipped.
2. A merge to `main` runs the same stages inside the main pipeline, as a third lane beside AWS and Azure. It starts after Lint
   and Type check, so the store is ready while `production` waits for approval.
3. The founder tries the change on the test store, then approves `production`, as today.

| Stage | AWS and Azure | Razer |
|---|---|---|
| Images | `Image · <service>`, on GitHub | `Build · Razer`, on the box, with the store's settings |
| Databases | `DB · <cloud> · flagship`, `tenants` | `DB · Razer · platform`, `store` |
| Services | `Release · <cloud> · <service>` | `Release · Razer · <service>`, each with its smoke test |
| Last check | `Post` | `Smoke · Razer`, then the commit becomes the current one |

The box runs one stage at a time and refuses one whose earlier stage has not passed. One release runs at a time; of the commits
that wait, only the newest is released. Run by hand, the workflow takes any commit on a branch.

## Decisions

| Topic | Choice | Why |
|---|---|---|
| Separation | The box has its own platform database and its own controller. | Store apps read the platform database directly (`packages/store-core/src/lib/tenant-registry/shared.ts`). Sharing live's would open it to a home network, and the live controller would include the store in crons, billing and rollouts. |
| Runtime | Docker Compose, on settings taken from live's own store renderer, controller manifest and edge rules at the commit being released. | The box's Kubernetes serves live's OCR and AI pictures and has run out of disk before. A setting or route added for live still arrives here; a new kind of service stops the release until `compose.yml` has it. |
| Databases | Two Postgres containers on the box, with TLS: the platform's and the store's own. | As on live, where each store has its own. |
| Cloud access | A dedicated AWS role and Azure identity, taken with one-hour tokens the box signs. They reach two test buckets, a test CDN and a test vault, and nothing of live's. | Founder's choice. No long-lived cloud key on the box. |
| Setup | `store.ts` registers the store (plan `enterprise`, no payment). No provisioning job runs. | `PROVISIONING_PROVIDER` stays unset, so the controller cannot launch a server. |
| Images | Built on the box from the commit's public tarball. | Live's images are arm64 and the box is x86_64; live's public keys and hosts are also built into them. |
| GitHub to box | Each stage is a GitHub-hosted job that joins the tailnet and runs one SSH command. The key accepts the release stages and status, nothing else. | **Never a self-hosted runner:** the repository is public, so a stranger's pull request could run code on the box. |
| Address | `*.localhost` through an SSH forward so far; `teststore.jeffistores.in` next (founder, 2026-12-20), see *Same as a provisioned store*. | One `*.jeffistores.in` record and certificate already cover every store. |
| Data | Made-up products, customers and orders. | Never a copy of live or of the local database, which holds real customers. |
| If the box is off | Only the Razer lane fails. The production release is not blocked. | It is a laptop on home Wi-Fi. |

## Kept off

| Risk | How |
|---|---|
| Emails | The network answers for Amazon's mail server with a mailbox on the box. Every mail can be read there, none leaves. |
| SMS, WhatsApp | `SMS_DISABLED`, `WHATSAPP_DISABLED`, and no provider keys. |
| Payments, couriers | Razorpay test keys only. No live Razorpay, Delhivery or Shiprocket keys. |
| Marketplaces, ads, push, calls | No keys; push switches off where they exist. |
| Scheduled jobs | None run by themselves; `test-store job <id>` runs one. |
| The box and the home network | Firewall rules keep the store's containers and builds off both and off the tailnet. |
| Live's OCR and pictures on the same box | Memory limits on every container, images built one at a time in a builder with a ceiling. |

## What it does not show
- Creating a store's servers on AWS or Azure, and live's Kubernetes rollout itself.
- AI features: there is no AI gateway beside the store yet.
- The exact release images: same code, different processor and public keys.
- Real messages, payments, deliveries, marketplace listings, or behaviour under heavy traffic.

## Needed from the founder
- Razorpay test keys, typed into the test store's payment settings.

## Next
- A browser test that signs in, buys with a test card and finds the order in the admin panel.
- An AI gateway on the box's own models.

## Same as a provisioned store (founder, 2026-12-20; not built yet)
The store must come out as the provisioning engine (`controller-service/src/lib/provisioning/`) leaves a new Enterprise
tenant. Its pipeline, step by step, against the test store as found on 2026-12-20:

| Engine step | Test store today | To do |
|---|---|---|
| `preflight`, `launch_server`, `attach_db_disk` | The box stands in for the rented server and disk. | Nothing. |
| `start_postgres`, `create_database`, `load_schema`, `seed_data` | Same code, own Postgres, starter catalogue. | Nothing. |
| `create_bucket`, `write_infra` | Registered with no bucket of its own. | Register its test bucket. |
| `generate_legals` | Not run. | Run it. |
| `seed_settings` | Not run: `site_settings` is empty, no owner or KYC is linked. | Made-up owner, KYC and warehouse in the registry, then run it. |
| `ensure_compute` | Same renderer, `medium` size. | `large`, the Enterprise plan's minimum. |
| `setup_delhivery` | Default warehouse only. | Nothing: no courier account. |
| `verify_serving` | The release's smoke test. | Check the public address too. |
| `issue_owner_certificate` | Issued, but the box's edge adds it to every visit. | `ensureOwnerAdmin` with its invite email; the browser presents it. |
| `activate`, `connect_crons` | Active; the jobs' ping is not checked. | Run the ping. |
| `build_site` | Not run: no pages. | Install the default pre-built site. |

**Address.** A new store needs no DNS change: `*.jeffistores.in` and its certificate reach live's edge. So live's edge gets
routes for the test store's hosts only, which pass over Tailscale to the box, with a TLS option that trusts the test store's
CA for its admin host. The box accepts that port from live's edge alone, since the edge vouches for the certificate. This
needs a Tailscale rule and a release of live's edge rules; the box being down then costs only these hosts.

**Stays different.** Docker instead of the cluster, Razorpay test keys, no SMS, WhatsApp or marketplace pushes, not in live's
controller or billing, hidden from search engines, and sign-in cookies kept to its own name (live's stores share
`.jeffistores.in`, so a shopper's sign-in here would replace the one on jeffistores.in).

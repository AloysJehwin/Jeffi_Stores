# Test store on the Razer box

**Status:** approved and built 2026-12-20 (`infra/deploy/test-store/`, its README has the commands). The deploy key and the Tailscale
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
| Separation | The box has its own platform database and its own controller. | Store apps read the platform database directly (`infra/shared/store-core/src/lib/tenant-registry/shared.ts`). Sharing live's would open it to a home network, and the live controller would include the store in crons, billing and rollouts. |
| Runtime | Docker Compose, on settings taken from live's own store renderer, controller manifest and edge rules at the commit being released. | The box's Kubernetes serves live's OCR and AI pictures and has run out of disk before. A setting or route added for live still arrives here; a new kind of service stops the release until `compose.yml` has it. |
| Databases | Two Postgres containers on the box, with TLS: the platform's and the store's own. | As on live, where each store has its own. |
| Cloud access | A dedicated AWS role and Azure identity, taken with one-hour tokens the box signs. They reach two test buckets, a test CDN and a test vault, and nothing of live's. | Founder's choice. No long-lived cloud key on the box. |
| Setup | `store.ts` registers the store (plan `enterprise`, no payment); `provision.ts` runs the engine's steps that need no cloud server. | The controller's own `PROVISIONING_PROVIDER` stays unset, so it cannot launch a server. |
| Images | Built on the box from the commit's public tarball. | Live's images are arm64 and the box is x86_64; live's public keys and hosts are also built into them. |
| GitHub to box | Each stage is a GitHub-hosted job that joins the tailnet and runs one SSH command. The key accepts the release stages and status, nothing else. | **Never a self-hosted runner:** the repository is public, so a stranger's pull request could run code on the box. |
| Address | `teststore.jeffistores.in` (founder, 2026-12-20), once a release of `main` brings live's edge its routes; `*.localhost` through an SSH forward until then. | One `*.jeffistores.in` record and certificate already cover every store. |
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

## A store abroad (2026-12-24)
The same platform also holds a German store, `teststore-de` (EUR, Europe/Berlin), for changes that only stores outside India
show. It has its own database, Redis and services, and is up only while it is tested, because the box is short of memory
(`infra/deploy/test-store/README.md`, The store abroad).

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

## Same as a provisioned store (founder, 2026-12-20)
The store comes out as the provisioning engine (`controller-service/src/lib/provisioning/`) leaves a new Enterprise tenant.
`infra/deploy/test-store/provision.ts` queues a job in the box's registry and the engine's own step runner works through it, once;
a job that failed goes on from its step at the next release.

| Engine step | Test store |
|---|---|
| `preflight`, `launch_server`, `attach_db_disk`, `start_postgres` | The box and `compose.yml` stand in for the rented server, disk and database pod. |
| `create_database`, `load_schema`, `seed_data` | Same code, own Postgres, starter catalogue (`store.ts`). |
| `create_bucket` | Its test bucket, made by `cloud.sh`. |
| `write_infra`, `generate_legals`, `seed_settings` | The engine's, from a made-up owner, KYC, warehouse and store profile. |
| `ensure_compute` | Same renderer, `large` size, the plan's minimum. |
| `setup_delhivery` | Default warehouse only: no courier account. |
| `verify_serving` | The release's smoke test. |
| `issue_owner_certificate` | The engine's, with its invite email. It never publishes to live's list of store CAs. |
| `activate`, `connect_crons`, `build_site` | The engine's: the "store is live" email, the jobs' ping, the default pre-built site. |

**Address.** A new store needs no DNS change: `*.jeffistores.in` and its certificate reach live's edge. So live's edge has routes
for the test store's hosts only (`infra/deploy/k8s/platform/49-test-store.yaml`), which pass over Tailscale to the box. The box
believes the client certificate that edge passes on, so its port is open to live's servers alone. A release of `main` brings the
routes; the box then moves with `setup.sh --public jeffistores.in` and a release. With the box off, only these hosts fail. No
new store can take the name (`createTenant`).

**Stays different.** Docker instead of the cluster, Razorpay test keys, no SMS, WhatsApp or marketplace pushes, not in live's
controller or billing, hidden from search engines, and sign-in cookies kept to its own name (live's stores share
`.jeffistores.in`, so a shopper's sign-in here would replace the one on jeffistores.in). Live's certificate portal does not know
the test certificate: `test-store certificate` gives it. Use a private window or another browser profile, since a browser signed in
to jeffistores.in sends those cookies here too.

# Edge and network: CloudFront → Traefik → services

2026-12-04. What the ingress and the network policies do, the numbers behind them, and what is left.
Nothing here has been applied to a cluster, and none of it has run under test or load yet.

## Where it lives

| What | File |
|---|---|
| Core Traefik (k3s bundled) chart values | `deploy/k8s/platform/10-traefik.yaml` |
| TLS options, transport, middlewares, class chains | `deploy/k8s/platform/30-edge.yaml` |
| AWS tenant edge Traefik | `deploy/k8s/edge/traefik-edge.yaml` |
| Route generation (platform and stores) | `packages/store-core/src/lib/k8s/traefik-routes.ts` |
| Platform routes (generated, `deploy/k8s/gen-routes.ts`) | `deploy/k8s/platform/49-routes.yaml` |
| Store routes and store NetworkPolicies | `packages/store-core/src/lib/k8s/tenant-workload.ts` |
| Platform NetworkPolicies | `deploy/k8s/platform/42-netpol.yaml` |

Both Traefiks read the same CRDs, so a class defined in `30-edge.yaml` applies on both.

## Route classes

Every generated route names one chain in `jeffi-edge`. A routing rule becomes several routes of one priority
(webhook, auth, the rest; pages split by method) whose matches never overlap.

| Class | Requests | Chain, in order |
|---|---|---|
| `static` | `/_next/`, app asset prefixes, file patterns | rate, inflight, retry, compress, security headers |
| `page-get` | page GET/HEAD | rate, inflight, breaker, retry, compress |
| `page` | other page methods (server actions), store `/api/` | rate, inflight, breaker, compress |
| `admin` | admin and controller hosts, `/admin`, admin APIs | rate, inflight, breaker |
| `auth` | `AUTH_PATHS` (OTP, login, signup, MFA, CLI auth, claim) | rate, inflight, 1 MB body, breaker |
| `webhook` | `WEBHOOK_PATHS`, a store's own-key payment webhooks | rate, inflight, 10 MB body |
| `service` | document service hosts | page budgets, breaker, compress, security headers |
| `public-api` | public API reads (defined, not attached yet) | rate, inflight, breaker, compress, API security headers |
| `public-api-write` | public API writes (defined, not attached yet) | as above plus 25 MB body |

`-cf` chains (the CloudFront origin routes) are the same but key on the address CloudFront appended to
`X-Forwarded-For`. `strip-client-cert`, `pass-client-cert` and `strip-asset-prefix` are attached as before.
A new sign-in or webhook path goes in `AUTH_PATHS` / `WEBHOOK_PATHS`; one left out gets page budgets and,
for a GET, a retry.

## Budgets

Per client address, **per route and per Traefik pod**: Traefik builds a middleware once for each router, so two
stores, or two paths of one store, never share a bucket. Over budget answers 429.

| Class | Requests/s (burst) | In flight | Why |
|---|---|---|---|
| static | 500 (1000) | 800 | a first page load pulls dozens of chunks and images; carrier NAT puts many shoppers on one address |
| page, service | 100 (300) | 200 | server renders plus Link prefetches, same shared addresses |
| admin | 100 (300) | 500 | grids and bulk actions fire many calls; live streams hold an in-flight slot |
| auth | 10 (40) | 50 | a person needs a handful; stops floods. The app's own OTP/login limits remain the brute-force guard |
| webhook | 250 (1000) | 200 | providers burst from few addresses, and a 429 only makes them send again later |
| public API | 100 (300) | 100 | far above the per-key limit (default 120/min), which stays the real one |

Body caps: auth 1 MB, webhooks 10 MB, public API writes 25 MB (over messaging's `/media` limit). Pages and admin
have none: Traefik's `buffering` holds the whole response too, which would stall streamed renders and uploads.

These are ceilings against floods, not tuned from traffic. Revisit them after a week of 429 counts.

## Circuit breaker and retry

`NetworkErrorRatio() > 0.50 || (ResponseCodeRatio(500, 600, 0, 600) > 0.50 && LatencyAtQuantileMS(50.0) > 8000)`,
check every 10 s, open for 5 s (503), recover over 10 s.

Looser than the usual `0.30 / 0.25` on purpose: Traefik's breaker has no minimum request volume, so on a quiet
route a low ratio trips on a single error. Errors alone do not open it unless they are also slow; a pod that cannot
be reached does. It is per route, so one store's failing route leaves the others alone. Webhooks have no breaker,
so errors never make the edge turn a provider's callback away. Static assets have none either.

Retry is 2 attempts (one retry) 100 ms apart, on static assets and page GET/HEAD only, and only while no pod has
received the request. Never on POST, auth, webhooks, payments or APIs.

## Load balancing

- Every generated Traefik service: `RoundRobin`, `passHostHeader`, `serversTransport: jeffi-edge-backend`.
  Endpoints list ready pods only, so truthful readiness probes decide who gets traffic.
- Transport: dial 5 s; response header 300 s (slow exports and AI calls; streams run on after the first byte);
  idle connections 4 s, under Node's 5 s keep-alive, so Traefik never reuses a connection the pod is closing;
  64 idle connections per pod.
- No sticky sessions. Voice holds live calls in memory (`CallRegistry`), but runs one replica and a websocket
  stays on its pod anyway. If voice ever scales out with pod-to-pod routing, its pods also need a policy letting
  them reach each other on 8080.
- No Traefik health checks: no backend lives outside the cluster.

## TLS, HTTP and keep-alive

- All three TLSOptions: TLS 1.2 or newer, ECDHE with AES-GCM or ChaCha20 only (TLS 1.3 suites are fixed by Go).
  Very old clients without these are refused.
- HTTP/2 stays on (Traefik's default). HTTP/3 is **not** enabled: it needs UDP 443 open on the Azure NSG, the AWS
  security group and ServiceLB, and shoppers on CloudFront hosts would not use the origin's.
- `websecure`: read 300 s, write unlimited (streams), idle 180 s. Both entry points drain 20 s on stop, matching
  the apps' SIGTERM drain.
- Security headers are added only where nothing sends them (build output, documents, public API). Next pages
  already send HSTS and friends from `store-core` middleware and `next.config`; no CSP is set or changed here.

## Client address

| Entry | Believes `X-Forwarded-*` from | Limits key on |
|---|---|---|
| core `web` (:80) | CloudFront ranges and the pod range `10.42.0.0/16` | CloudFront routes: last XFF entry |
| core `websecure` | CloudFront ranges | apex, www, forms (CloudFront routes, `-cf` chains): last XFF entry; every other host: the connection's address |
| AWS edge | nobody (nothing proxies it) | the connection's address |

CloudFront list: `https://d7uri8nf7uskq.cloudfront.net/tools/list-cloudfront-ips`, adjacent ranges merged. It
changes; refresh it when AWS does.

### The core very likely does not see client addresses

`deploy/azure/cloud-init/core.sh` installs k3s with `--node-external-ip`, and k3s's networking docs say not to set
it where `externalTrafficPolicy: Local` must keep the client address. ServiceLB's pod also masquerades what it
forwards. Not checked on the live cluster. **Check:** the first field of a few access-log lines of the core Traefik.
If it is `10.42.x.x`:

- On `websecure` (platform admin, controller and other direct hosts) every client is one address, so each budget
  above is a ceiling **per route for everybody**. At today's traffic that is still ample (auth: 600 a minute), but
  one abuser can use up a route's budget for the rest. The apps' own per-address limits are already blind the same
  way, with or without this change.
- CloudFront traffic on `web` is still keyed right, which is why the pod range is trusted there. The same trust
  lets a caller who skips CloudFront on :80 forge the header (before, `web` believed anyone).
- Store hosts are unaffected: the AWS edge uses `hostPort`, which keeps the address.
- **Fix** (separate change, needs a maintenance window): publish the core Traefik on `hostPort` like the edge, then
  drop `10.42.0.0/16`.

## NetworkPolicies

k3s enforces them with its built-in kube-router controller (`core.sh` does not pass `--disable-network-policy`).
Not verified on the live cluster. Kubelet probes from the pod's own node are always let through.
Egress is open everywhere: DNS, the internet and calls out are unchanged.
A new pod is admitted only a few seconds after it starts, and until then its connections hang. A one-off job
therefore waits for what it calls (the tenant fan-out, the backup) or retries (`deploy/k8s-cron.mjs`).

**This is the riskiest part to release.** Before, any pod in `jeffi` or `kube-system` reached every `jeffi` pod on
every port; now only the paths below work. The matrix comes from the manifests and the code, not from observed
traffic, and a missed caller shows up as a timeout. In store namespaces `jeffi` and `kube-system` also lose their
all-ports access.

### `jeffi` namespace (default deny ingress)

| Target | Port | Callers |
|---|---|---|
| any app pod | app ports | Traefik (`kube-system`; also 8089 for the ACME solver), controller |
| controller | 3000 | admin, public API (both copies), voice, cron jobs, release jobs |
| admin | 3000 | public API (both copies), release jobs |
| storefront | 3000 | admin, mobile (both copies) |
| messaging | 3101 | storefront, admin, business, documents, showcase, public API (both) |
| documents | 3102 | storefront, admin, business, public API (both) |
| AI gateway | 8080 | platform services; stores (`ai-gateway-from-stores`) |
| redis | 6379 | platform services, release jobs |
| redis-edge | 6379 | public-api-edge, mobile-edge |
| ai-redis | 6379 | AI gateway |
| flagship Postgres (Azure) | 5432 | this namespace, stores (`flagship-postgres-from-stores`) |
| every pod | all | `observability`, node address ranges (`ingress-from-edge`) |

"Platform services" are pods labelled `jeffi.io/tenant: jeffi-stores`. A new in-cluster caller needs a line in
`42-netpol.yaml`, or it times out. A new platform deployment needs that label.

### Store namespaces `jeffi-tenant-{slug}`

| Target | Port | Callers |
|---|---|---|
| app pods | 3000, 3101, 3102 | Traefik (also 8089), `jeffi` |
| the store's Postgres (node mode) | 5432 | `jeffi`, the store's pods |
| the store's Redis | 6379 | the store's pods |
| every pod | all | the same namespace, `observability`, node address ranges |

Existing stores get the new policies when their workload is next applied (the rollout's tenant fan-out).

## Not covered by this change

Routes outside its files still have no class. Attach these (all middlewares in `jeffi-edge`, services through
`balanced()` or the same three fields in YAML):

| Route | Class |
|---|---|
| `46-document-service.yaml` | `class-service`, plus `serversTransport` |
| `47-public-api-service.yaml` (and `public-{slug}`), `edge/shared-services.yaml` public-api-edge | `/webhooks/` `class-webhook`; GET/HEAD `class-public-api`; writes `class-public-api-write` |
| `48-mobile-service.yaml` | `class-page`; its CloudFront origin is HTTPS, so check the client address first (above) |
| `48-showcase-service.yaml`, controller `lib/domains/showcase-routes.ts` | `class-page` |
| `48-voice-service.yaml` | none: long websockets |

Also outside it: the apps' limiter keys on the **first** `X-Forwarded-For` entry, which a caller can set through
CloudFront; it should take the last one a trusted proxy added.

## Releasing

1. `30-edge.yaml` before any route that names a class (the rollout's shared step does). A route naming a missing
   middleware answers errors.
2. Azure: `overlays/azure/patches/traefik-core.yaml` replaces the whole of `valuesContent`. It must carry the
   same values as `10-traefik.yaml` plus its `labelSelector`, or the core keeps today's config.
3. After release: Traefik logs clean of middleware and TLS errors; sign in on a store and the platform; send a
   test webhook; watch 429 and 503 counts for a day; check the access-log client address.
4. Priority classes: leave Traefik as it is. k3s's bundled chart already sets `system-cluster-critical` on the
   core and the edge manifest sets `system-node-critical`; naming `jeffi-platform-core` would lower them.
5. Rollback: revert the commit and release; the old routes name only the old middlewares.

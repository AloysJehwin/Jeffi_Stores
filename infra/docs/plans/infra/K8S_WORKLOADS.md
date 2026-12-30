# Kubernetes workload baseline

What every Deployment and CronJob carries, why, and what it costs. Covers `infra/deploy/k8s/platform/`, the workload parts of
`infra/deploy/k8s/edge/shared-services.yaml` and `overlays/azure/postgres.yaml`, and the per-store generator
(`infra/shared/store-core/src/lib/k8s/tenant-workload.ts` and `baseline.ts`). Not covered: Traefik, the edge routes,
NetworkPolicies, observability.

## The baseline

| Area | Apps (Next and Node) | Notes |
|---|---|---|
| Probes | liveness and startup `/api/health` (Next) or `/healthz` (Node); readiness `/api/ready` or `/readyz` | startup allows a cold Next start; liveness never calls a dependency |
| Shutdown | `preStop` sleep 5 s (10 s for the store apps and controller); grace at least preStop + 20 s drain | exec `sleep`, which every image has |
| Rollout | `maxUnavailable: 0`, `maxSurge: 1`, `revisionHistoryLimit: 5` (stores keep 3) | the platform's services that never go below two pods roll one at a time (below); store exceptions below |
| Pod security | non-root, `seccompProfile: RuntimeDefault`, no privilege escalation, drop `ALL` | |
| Root filesystem | read-only, with mounts for what is written (below) | stores only with `TENANT_READONLY_ROOTFS=true` |
| API token | `automountServiceAccountToken: false` | kept by the controller (provisions stores) and `ecr-refresh` (writes the pull secret) |
| Spread | soft (`ScheduleAnyway`) topology spread on every platform service that can run two copies | one core node today; stores on several servers already spread |
| Telemetry | `envFrom` the optional ConfigMap `jeffi-telemetry`, first in the list | secrets and explicit `env` win over it; absent changes nothing |

## Read-only root filesystems

What each workload writes, found by reading the code and images; none of it was run in a container.

| Workload | Writable |
|---|---|
| Next apps | `/tmp` (certificate work uses openssl there), `/app/<app>/.next/cache` (resized images capped at 256 MB by `next.base.js`, cached fetches). `HOME=/tmp` |
| Node services and their edge copies, AI gateway | `/tmp` (tsx keeps its cache there). `HOME=/tmp` |
| voice | `/tmp` and `/state`, as before |
| Redis (platform, AI, edge, store) | `/data` |
| Flagship Postgres | the data disk, `/var/run/postgresql`, `/tmp` |
| `ecr-refresh`, cron jobs | `/tmp`, or nothing |

A path missed here shows as `EROFS` in that pod's log. Next only warns when it cannot write a cache entry. To undo for
one service, drop `readOnlyRootFilesystem: true` from its manifest.

Stores take it only with `TENANT_READONLY_ROOTFS=true` (controller env, default off). The platform runs the same images
read-only first; turn the flag on once those have served without write errors. The old all-in-one store app stays
writable, because it keeps whatever image it already runs.

## Priority classes

| Class | Value | Used by |
|---|---|---|
| `jeffi-database` | 1000000 | flagship Postgres (already existed) |
| `jeffi-platform-core` | 100000 | platform services, the cron runner, Redis and AI Redis, `ecr-refresh`, the database backup, the edge pods |
| `jeffi-tenant` | 10000 | store pods |
| `jeffi-batch` | -10 | the cron runner's stand-in CronJobs (below unclassified pods) |

All are `preemptionPolicy: Never`: they order eviction under node pressure and the scheduling queue, and never kill a
running pod to place another. They live in `00-namespaces.yaml`, which a release applies before any service or store.

`ecr-refresh` is platform core rather than batch because image pulls fail once its secret goes stale. Core Traefik
needs nothing: the chart k3s bundles already runs it as `system-cluster-critical`, above all of these.

## Platform services

Requests → limits per pod. Limits are unchanged from before this work, so nothing is throttled that was not before.

| Service | Copies (HPA) | CPU | Memory | HPA targets (per pod) | PDB | Notes |
|---|---|---|---|---|---|---|
| controller | 2 (2–2) | 100m → 1500m | 768Mi → 1400Mi | 700m, 1200Mi | min 1 | capped by the connection budget |
| storefront | 2 (2–3) | 75m → 1500m | 384Mi → 1Gi | 700m, 870Mi | min 1 | max was 2 |
| admin | 2 (2–2) | 75m → 1500m | 512Mi → 1400Mi | 700m, 1200Mi | min 1 | capped by the connection budget |
| business | 2 (2–2) | 25m → 1500m | 256Mi → 768Mi | 700m, 650Mi | min 1 | capped by the connection budget |
| messaging | 1 | 50m → 500m | 192Mi → 384Mi | none | none | pollers run on the lock holder only (below), so a second copy is possible; not raised here |
| documents | 1 (1–2) | 50m → 1 | 256Mi → 512Mi | 700m, 430Mi | max unavailable 1 | its flood limit is per pod, so two pods double the ceiling |
| public-api | 1 (1–2) | 25m → 500m | 128Mi → 256Mi | 350m, 220Mi | max unavailable 1 | rate limits shared through Redis |
| mobile | 1 (1–2) | 25m → 500m | 128Mi → 256Mi | 350m, 220Mi | max unavailable 1 | rate limits shared through Redis |
| showcase | 1 (1–2) | 25m → 1 | 256Mi → 512Mi | 700m, 430Mi | max unavailable 1 | counters shared through Redis |
| voice | 1 | 250m → 2 | 512Mi → 1536Mi | none | none | singleton: live calls are held in the process; plus `wif-minter` 10m/32Mi → 100m/96Mi |
| ai-gateway | 2 (2–3) | 200m → 1 | 256Mi → 512Mi | 700m, 430Mi | min 1 | readiness stays `/healthz`, see below |
| redis | 1 | 10m | 128Mi → 128Mi | none | none | `Recreate`; request raised from 32Mi to the limit; runs as the redis user |
| ai-redis | 1 | 10m | 256Mi → 256Mi | none | none | `Recreate`; request raised from 64Mi to the limit |

- **HPA targets are per-pod averages (`AverageValue`), not utilization.** The CPU requests are small on purpose, so a
  utilization target would read as permanently exceeded and pin every service at its maximum.
- Scale-down waits 300 s and removes one pod per 120 s.
- Where an HPA owns the count the manifest has no `replicas`, so a release does not reset it.
- No PDB on a singleton: it would block a node drain.
- **ai-gateway readiness:** `/readyz` also checks Redis and the laptop gateway, both shared, so one outage would take
  every replica out of the Service at once.
- Cron runner: 10m/64Mi → 192Mi, one replica; a second one overlaps in a rollout. Its stand-in CronJobs (suspended):
  10m/48Mi → 128Mi, `jeffi-batch`, read-only root, no token (generated by `infra/deploy/k8s/gen-cronjobs.ts`).
- Edge (AWS, 2 vCPU / 2 GiB): stays at one copy of each. Redis 10m/64Mi, public-api 25m/128Mi → 500m/256Mi, mobile
  parked at 0 with the same shape.

## Node capacity (core: 4 vCPU, 32 GiB)

| | CPU requests | Memory requests |
|---|---|---|
| Services at their minimum copies | 1.4 vCPU | 6.1 GiB |
| Flagship Postgres (limit 6 GiB) | 0.5 vCPU | 3 GiB |
| Extra when every HPA is at its maximum | 0.4 vCPU | 1.4 GiB |
| Traefik, cert-manager, Coroot, headlamp (approximate) | 0.1 vCPU | 1.2 GiB |
| **Total at maximum** | **about 2.4 vCPU** | **about 11.7 GiB** |

Memory limits at maximum are about 17 GiB for the services plus 6 GiB for Postgres, under the node's 32 GiB. A rollout
adds one surge pod per service being rolled, except storefront, admin, business, controller and the AI gateway: never
below two pods (HPA), they roll with `maxSurge: 0`, `maxUnavailable: 1`, one pod at a time.

## Database connections: the real ceiling

The flagship runs `max_connections=300`. Pools open lazily, so these are theoretical worst cases:

| | Connections |
|---|---|
| Today, every pool full | about 226 |
| Every HPA at its maximum (+66) | about 292 |
| The same during a rollout surge | about 315 |

Per pod: a Next app about 18 (`DB_POOL_MAX` 15 plus 3 for the control plane), showcase about 6. The Node services' pool
sizes are fixed in `infra/shared/tenancy`, so `DB_POOL_MAX` does not change them. Each store pod adds up to 3 control-plane
connections on top.

Each messaging pod, the platform's and every store's, holds one more flagship connection for the poller lock.

Before raising the maximum for controller, admin or business, raise `max_connections` to 400 at a planned database
restart, or put a pooler in front.

## Messaging poller lock

The WhatsApp template syncs and the delivery sync run on one pod per scope (the platform, or one store): the holder of a
Postgres advisory lock (`messaging-service/src/leader.ts`), kept on a connection of its own. A pod that stops frees it
at once; one whose server vanishes is dropped after about 90 s. Another pod takes over at its next tick, so after a
rollout or a failover a sync can wait one interval (10 minutes for templates, 1 for delivery). Sends and the bulk queue
do not depend on it (the queue claims rows with `SKIP LOCKED`).

## Flagship Postgres and `ecr-refresh`

Postgres runs its init and server containers non-root, read-only, with no capabilities. The StatefulSet is `OnDelete`,
so a release changes nothing until the pod is restarted by hand, at a planned time; watch that it comes back ready.
`ecr-refresh` runs as an unprivileged user with a scratch `HOME`.

## Store workloads

`baseline.ts` holds the shared pieces. Store pod sizes (`POD_RESOURCES`) and the compute the owner pays for are
unchanged.

- Apps, messaging, documents and the store's Redis get the pod security, telemetry and probes above.
- HPA keeps the CPU utilization target of 70 % and adds a memory average at 85 % of the pod's limit, with the same slow
  scale-down. PDB (`minAvailable: 1`) when a service runs two copies.
- Rollout: the storefront and multi-copy services surge; a single-copy back-office service still restarts in place, so
  small servers need no spare room. With two or more copies **and** an autoscaler, one may go down during the surge:
  capacity validation does not count a rollout on top of a full scale-out.
- Priority: a store on a managed database takes `jeffi-tenant` at once. A node-mode store (Postgres on its own server)
  takes it only with `TENANT_NODE_DB_BASELINE=true`, together with the database's security settings, because changing
  the database pod restarts it and the apps must not outrank their own database.
- `jeffi-telemetry` is copied from the `jeffi` namespace into each store's namespace when the store is applied.
- `controller-service/src/lib/infrastructure/flagship.ts` only reads the live cluster; there is nothing to change there.

## First release

1. **Merge with the health-endpoint work.** Messaging, documents, public-api and mobile need `/readyz`, exempt from
   auth and host checks; the Next apps need `/api/ready`. Without them new pods never turn ready and the rollout stalls.
   A single-copy store service that restarts in place would be down until it is rolled back.
2. Redis restarts once (platform and AI Redis keep their data on disk). Each store's Redis restarts once and has no
   disk, so pending one-time codes and counters are lost: release at a quiet hour.
3. Node-mode databases do not restart. The flagship database does not restart either.
4. After it, check the platform pods' logs for `EROFS`, and that `ecr-refresh` has run once successfully.

## Left to do

- cert-manager, Coroot and headlamp have no priority class.
- `TENANT_READONLY_ROOTFS=true` and `TENANT_NODE_DB_BASELINE=true`, once their conditions above are met.
- A second platform messaging copy, if wanted.
- Preemption (`preemptionPolicy`) once there is more than one core node.

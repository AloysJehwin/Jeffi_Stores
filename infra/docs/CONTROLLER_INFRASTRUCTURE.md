# Controller: Clouds & nodes

`controller.<root>/infrastructure` (controller-service, `(controller)/controller/infrastructure/page.tsx`). Built
2026-11-29 for Tracks C/D of [`plans/CONTROLLER_PANEL_PLAN.md`](plans/CONTROLLER_PANEL_PLAN.md). What each store runs and
costs in detail stays on **Instances** (`/instances`); this page links there instead of repeating it.

## Tabs

| Tab | Shows | Source |
|---|---|---|
| Clouds | AWS and Azure: account / subscription, regions, node health, stores, month-to-date cost | config + `tenant_infra` + cluster |
| Clusters & nodes | The cluster (API server, version, how it was read) and every node: cloud, role, store, CPU / memory (used, or requested without metrics-server), ready / cordoned, pods per node | Kubernetes API |
| Stores | Each store with infrastructure, grouped by cloud, region and cluster: servers (pool / own), nodes its pods run on, pods ready, database, bucket, AWS cost this month; links to the store and its instance | `listTenants` + `costsFor` + cluster |
| Provisioning | Each store's latest build that is pending, running or failed, with its step timeline (the tenant page's `PipelineView`), Retry and Cancel | `provisioning_jobs`, `provisioning_step_events` |
| Capacity | Per cloud: vCPU quota against the cluster's servers there, CPU and memory reserved by pods; shared-pool seats | config + cluster |

The KPI row (cluster, nodes ready, stores with infrastructure, builds in progress / stuck, failed builds) is on every tab.

## Reading the cluster

`lib/infrastructure/cluster.ts` makes GET requests only (nodes, pods, tenant namespaces, `metrics.k8s.io` nodes,
`/version`), caches them for 30 s and gives up after 10 s. It never throws: a failure becomes the "Cluster not connected"
state with the reason.

How it connects (`lib/infrastructure/kubeconfig.ts`):

1. **In the cluster:** the pod's ServiceAccount (`jeffi-stores-controller-service`). The `jeffi-provisioner` ClusterRole
   already allows listing nodes, pods, namespaces and `metrics.k8s.io` nodes; nothing new to apply.
2. **Elsewhere:** only the file named by `INFRA_KUBECONFIG` (optional `INFRA_KUBE_CONTEXT`; token or client-certificate
   users; exec plugins are refused). Never `KUBECONFIG` or `~/.kube/config`: a developer Mac's default context is an
   unrelated work cluster. Locally that means `INFRA_KUBECONFIG=~/.kube/jeffi-azure.yaml` reads production over the
   tailnet, read-only; leave it unset to see the not-connected state.
3. Otherwise: not connected.

`INFRA_CLUSTER_NAME` names the cluster (default `jeffi`, or the kubeconfig's cluster name).

A node's cloud is its `jeffi.io/cloud` label (the Azure core and the AWS edge set it), else its provider id, else AWS
for store servers (`jeffi.io/role` `dedicated` / `pool-basic`), the only place stores are built today.

## Clouds and cost

- **Account / subscription:** `AWS_ACCOUNT_ID` / `AZURE_SUBSCRIPTION_ID` from the environment, else
  `platform_infra.cloud_accounts`, JSON `{"aws":{"account","region"},"azure":{"subscription","region","resourceGroup"}}`.
  Neither is set today, so the page says "Not recorded".
- **Regions:** the configured region (`AWS_REGION` / `AZURE_REGION`, defaults `us-east-1` / `centralindia`), plus the
  stores' `tenant_infra.region` and the nodes' `topology.kubernetes.io/region`.
- **A store's cloud** is read from its region (AWS regions look like `us-east-1`, Azure's like `centralindia`; `local` is a
  developer database). Track D's `tenant_infra.cloud` column replaces this when stores can be built on Azure.
- **Month-to-date cost:** AWS is an estimate: each store's servers at list price (`compute_prices` through `costsFor`'s
  `awsMonth`), for the part of the month (IST) since its compute was applied. It leaves out the edge, S3, Route 53 and SES.
  The DB holds no Azure or AWS bill, so Azure shows "No Azure cost data in the database".

## Capacity

- **Quota:** `EC2_VCPU_QUOTA` (the provisioning ConfigMap's working cap, 32) else `platform_infra.ec2_vcpu_quota`;
  `AZURE_VCPU_QUOTA` else `platform_infra.azure_vcpu_quota`. Without one the page says "Unknown".
- **Used:** the vCPU capacity of the cluster's nodes on that cloud (no EC2 or Azure API call). An instance that hasn't
  joined the cluster isn't counted.
- **Pool:** Ready, schedulable `jeffi.io/pool=basic` nodes × their `jeffi.io/pool-capacity` (capped at
  `POOL_NODE_CAPACITY`), against the namespaces placed on the pool.

## Actions

Both are `POST`, take JSON, and act on the store's **latest** job only (an older job id gets 409).

| Route | Body | Does |
|---|---|---|
| `/api/admin/ecom/infrastructure/jobs/{jobId}/retry` | `{ fromStep? }` | `resumeProvisioningJob` (from the failed step, or an earlier step of the job's own pipeline), then runs one step at once (`advanceProvisioningJob`). Refused (409) for a stopped or rolled-back build or a deprovisioned store. |
| `/api/admin/ecom/infrastructure/jobs/{jobId}/cancel` | `{ reason? }` | `stopProvisioningJob`: waits up to a minute for a step in flight, then fails the job for good. A cancelled build is never resumed: deprovision the store from its page, or its owner sets it up again. Nothing it built is torn down. |

Each is recorded through one function, `auditInfrastructure()` (`lib/infrastructure/audit.ts`). Today it writes
`admin_audit_log`: `entity_type = 'provisioning_job'`, `action = 'update'`, `metadata.op` `retry` or `cancel`, with the
store, the step and the operator's email. When the controller gets its own audit table, only that function changes.

## Access

All gating is in `lib/infrastructure/access.ts`. The page and the routes see only an `InfraActor` (`{ id, email }`, with
an opaque id) and never key on an `admins` id, so the controller's own principal (`controller_users`) can replace the
admin session there alone.

- **Page:** the controller layout and middleware gate on `controllerRefusal`. The page checks it again through
  `infrastructurePageActor()` and redirects to `/` otherwise.
- **Actions:** `requireInfrastructure(request, 'write')` (`lib/infrastructure/access.ts`) needs all of:
  - the caller's own controller session (`controllerApiVerdict`);
  - the scope hook;
  - a passkey or authenticator step-up within the controller's window (`controllerSessionVerdict`).

  The middleware asks the same on the controller host. The route repeats it, so an admin-panel session or another host
  can't run an action. `StepUpGuard` catches the 403 and retries.
- **Future scopes:** `infrastructureScopeRefusal(caller, 'read' | 'write')` is where Track E's `infrastructure:read` /
  `infrastructure:write` controller roles plug in. It allows every controller owner today.

## Files

- `controller-service/src/lib/infrastructure/`: `access.ts`, `audit.ts`, `kubeconfig.ts`, `cluster.ts`, `load.ts`
- `controller-service/src/components/controller/infrastructure/`: `CloudsPanel`, `NodesPanel` (and `ClusterNotConnected`), `StoresPanel`, `ProvisioningPanel`, `CapacityPanel`, `UsageBar`, `format.ts`
- `controller-service/src/app/api/(admin)/admin/ecom/infrastructure/jobs/[jobId]/{retry,cancel}/route.ts`
- Tests: `controller-service/tests/lib/infrastructure/`, `tests/api/admin/ecom/infrastructure/`, `tests/components/controller/infrastructure-panels.test.tsx`

## Not done

- The flagship isn't a `tenants` row yet (Track C), so the Azure core shows on the Clouds and Nodes tabs, not under Stores.
- No cloud bill import, so real month-to-date AWS and Azure costs aren't shown.
- No per-node actions (cordon, drain) and no cluster writes of any kind.

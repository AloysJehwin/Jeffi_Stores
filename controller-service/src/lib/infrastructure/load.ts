import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { listTenants, type TenantListRow } from '@/lib/tenant-registry/tenants'
import { stoppedSql } from '@/lib/tenant-registry/provisioning'
import { normalizeSpec } from '@/lib/compute/spec'
import { costsFor, istMonthStart } from '@controller/lib/ecom/cost'
import { flatSteps, pipelineOf, type StoredPipeline } from '@controller/lib/provisioning/pipeline'
import { stuckAfterMs } from '@controller/lib/provisioning/alerts'
import { flagshipRegion } from '@controller/lib/ecom/flagship-ids'
import { getCluster, type ClusterState, type NodeRow } from './cluster'

// Data for Clouds & nodes, read from the control plane and (when connected) the cluster. Never calls a cloud API.

export type CloudId = 'aws' | 'azure'
export type StoreCloud = CloudId | 'local' | 'unknown'

/** AWS regions are like us-east-1 and Azure's like centralindia; 'local' is a developer database. */
export function cloudOfRegion(region: string | null | undefined): StoreCloud {
  const r = (region ?? '').trim().toLowerCase()
  if (!r) return 'unknown'
  if (r === 'local') return 'local'
  if (/^[a-z]{2}(-gov)?-[a-z]+-\d+$/.test(r)) return 'aws'
  if (/^[a-z]+\d*$/.test(r)) return 'azure'
  return 'unknown'
}

interface CloudConfig {
  aws?: { account?: string; region?: string }
  azure?: { subscription?: string; region?: string; resourceGroup?: string }
}

export interface InfraConfig {
  accounts: CloudConfig
  quotas: Record<CloudId, { limit: number | null; source: string | null }>
}

const posInt = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null
}

/** Accounts and quotas: env first (the provisioning ConfigMap), then platform_infra (cloud_accounts, *_vcpu_quota). */
export async function loadInfraConfig(env: NodeJS.ProcessEnv = process.env): Promise<InfraConfig> {
  const rows = await controlPlanePool()
    .query<{ key: string; value: string | null }>(`SELECT key, value FROM platform_infra WHERE key IN ('cloud_accounts', 'ec2_vcpu_quota', 'azure_vcpu_quota')`)
    .then(r => r.rows, () => [] as { key: string; value: string | null }[])
  const kv = Object.fromEntries(rows.map(r => [r.key, r.value]))
  let stored: CloudConfig = {}
  try {
    stored = kv.cloud_accounts ? (JSON.parse(kv.cloud_accounts) as CloudConfig) : {}
  } catch {}
  const quota = (envKey: string, dbKey: string) => {
    const e = posInt(env[envKey])
    if (e) return { limit: e, source: `${envKey} (provisioning ConfigMap)` }
    const d = posInt(kv[dbKey])
    return d ? { limit: d, source: `platform_infra.${dbKey}` } : { limit: null, source: null }
  }
  return {
    accounts: {
      aws: { account: env.AWS_ACCOUNT_ID || stored.aws?.account, region: stored.aws?.region || env.AWS_REGION || 'us-east-1' },
      azure: {
        subscription: env.AZURE_SUBSCRIPTION_ID || stored.azure?.subscription,
        region: stored.azure?.region || flagshipRegion(env),
        resourceGroup: stored.azure?.resourceGroup,
      },
    },
    quotas: { aws: quota('EC2_VCPU_QUOTA', 'ec2_vcpu_quota'), azure: quota('AZURE_VCPU_QUOTA', 'azure_vcpu_quota') },
  }
}

// ── Stores ───────────────────────────────────────────────────────────────────────────────────────────────

export interface StorePlacement {
  id: string
  slug: string
  name: string
  status: string
  plan: string | null
  cloud: StoreCloud
  region: string | null
  /** 'platform': Jeffi Stores, on the platform core. */
  placement: 'pool' | 'dedicated' | 'platform' | null
  /** On-node Postgres, its own RDS or a shared database host. */
  database: 'node' | 'dedicated' | 'shared' | null
  bucket: string | null
  /** Nodes its pods run on (connected cluster only). */
  nodes: string[] | null
  pods: { ready: number; total: number } | null
  jobStatus: string | null
  /** AWS's monthly bill for its compute, INR, at list price; null without an applied spec or price. */
  awsMonth: number | null
  /** That, for this month so far. */
  awsMtd: number | null
  /** Jeffi Stores (kind 'flagship'). */
  flagship: boolean
}

export interface StoreGroup {
  key: string
  cloud: StoreCloud
  region: string | null
  cluster: string
  stores: StorePlacement[]
}

const HOUR = 3_600_000

/** The part of a monthly cost run so far this month (IST), from max(appliedAt, month start). */
export function monthToDate(monthly: number | null, appliedAt: string | null, now = new Date()): number | null {
  if (monthly == null || !appliedAt) return null
  const start = istMonthStart(now)
  // 32 days on from an IST month start is always inside the next IST month.
  const next = istMonthStart(new Date(start.getTime() + 32 * 24 * HOUR))
  const from = Math.max(new Date(appliedAt).getTime(), start.getTime())
  const hours = Math.max(0, (now.getTime() - from) / HOUR)
  const total = (next.getTime() - start.getTime()) / HOUR
  return Math.round(((monthly * hours) / total) * 100) / 100
}

function placementOf(r: TenantListRow, cluster: ClusterState): StorePlacement['placement'] {
  if (cluster.connected && cluster.storePods[r.slug]) return cluster.poolStores.includes(r.slug) ? 'pool' : 'dedicated'
  const spec = r.applied ? normalizeSpec(r.applied) : null
  if (spec) return spec.node.placement
  if (r.ec2_target === 'pool') return 'pool'
  return r.ec2_target || r.ec2_instance_id ? 'dedicated' : null
}

/** Stores that have infrastructure (a tenant_infra row, or Jeffi Stores), with where they run. */
export async function loadStorePlacements(cluster: ClusterState, now = new Date(), azureRegion = flagshipRegion()): Promise<StorePlacement[]> {
  const rows = (await listTenants({ product: 'store' })).filter(r => r.status !== 'terminated' && (r.kind === 'flagship' || r.region || r.rds_endpoint || r.s3_bucket || r.ec2_target))
  const costs = await costsFor(rows, now)
  return rows.map(r => {
    const spec = r.applied ? normalizeSpec(r.applied) : null
    const flagship = r.kind === 'flagship'
    const awsMonth = cloudOfRegion(r.region) === 'aws' ? (costs[r.id]?.awsMonth ?? null) : null
    return {
      id: r.id,
      slug: r.slug,
      name: r.display_name || r.slug,
      status: r.status,
      plan: r.plan ?? null,
      // Jeffi Stores has no tenant_infra row: it is on the cloud its tenant row says, on the platform core in its own
      // namespace, with Postgres on the core node and the platform's bucket.
      cloud: flagship && cloudOfRegion(r.region) === 'unknown' ? r.cloud : cloudOfRegion(r.region),
      region: r.region ?? (flagship && r.cloud === 'azure' ? azureRegion : null),
      placement: flagship ? 'platform' : placementOf(r, cluster),
      database: flagship ? 'node' : (spec?.db.mode ?? (r.rds_endpoint ? 'dedicated' : null)),
      bucket: r.s3_bucket ?? (flagship ? process.env.S3_BUCKET_NAME?.trim() || null : null),
      nodes: cluster.connected ? (cluster.storeNodes[r.slug] ?? []) : null,
      pods: cluster.connected ? (cluster.storePods[r.slug] ?? { ready: 0, total: 0 }) : null,
      jobStatus: r.job_status ?? null,
      awsMonth,
      awsMtd: monthToDate(awsMonth, r.applied_at, now),
      flagship,
    }
  })
}

const CLOUD_ORDER: StoreCloud[] = ['aws', 'azure', 'local', 'unknown']

/** Grouped by cloud, region and cluster. */
export function groupStores(stores: StorePlacement[], cluster: ClusterState): StoreGroup[] {
  const name = cluster.connected ? cluster.name : process.env.INFRA_CLUSTER_NAME || 'jeffi'
  const groups = new Map<string, StoreGroup>()
  for (const s of stores) {
    const clusterLabel = s.cloud === 'local' ? 'local database' : name
    const key = `${s.cloud}|${s.region ?? ''}|${clusterLabel}`
    const g = groups.get(key) ?? { key, cloud: s.cloud, region: s.region, cluster: clusterLabel, stores: [] }
    g.stores.push(s)
    groups.set(key, g)
  }
  return [...groups.values()].sort(
    (a, b) => CLOUD_ORDER.indexOf(a.cloud) - CLOUD_ORDER.indexOf(b.cloud) || (a.region ?? '').localeCompare(b.region ?? '')
  )
}

// ── Clouds ───────────────────────────────────────────────────────────────────────────────────────────────

export interface CloudView {
  id: CloudId
  label: string
  /** What runs there. */
  runs: string
  account: { label: string; value: string | null }
  regions: string[]
  status: 'healthy' | 'degraded' | 'no_nodes' | 'unknown'
  statusNote: string
  nodes: { ready: number; total: number } | null
  stores: number
  /** Jeffi Stores runs on this cloud. */
  flagship: boolean
  mtd: { inr: number | null; note: string }
}

const DESCRIPTORS: Record<CloudId, { label: string; runs: string; account: string }> = {
  aws: { label: 'AWS', runs: 'Store servers and the tenant edge; Route 53, CloudFront, S3, SES and ECR', account: 'Account' },
  azure: { label: 'Azure', runs: 'Platform core, flagship Postgres and Key Vault', account: 'Subscription' },
}

/** Azure's bill this month so far in INR, from platform_costs (credits left out); a note says when there are no rows. */
export async function loadAzureMtd(now = new Date()): Promise<CloudView['mtd']> {
  const ist = new Date(now.getTime() + 330 * 60_000)
  const first = `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-01`
  let r: { inr: string | null; n: number; last_day: string | null } | null = null
  try {
    r = (
      await controlPlanePool().query<{ inr: string | null; n: number; last_day: string | null }>(
        `SELECT sum(amount_inr) AS inr, count(*)::int AS n, max(day)::text AS last_day FROM platform_costs WHERE source = 'azure' AND day >= $1::date AND category <> 'credits'`,
        [first]
      )
    ).rows[0]
  } catch {
    r = null
  }
  if (!r || !r.n || r.inr == null) return { inr: null, note: 'No Azure cost data in the database' }
  return { inr: Math.round(Number(r.inr)), note: `Billed so far this month, through ${r.last_day}; the whole subscription (Cost Management, actual cost)` }
}

export function cloudViews(cfg: InfraConfig, stores: StorePlacement[], cluster: ClusterState, azureMtd?: CloudView['mtd']): CloudView[] {
  return (['aws', 'azure'] as CloudId[]).map(id => {
    const d = DESCRIPTORS[id]
    const mine = stores.filter(s => s.cloud === id)
    const nodes: NodeRow[] = cluster.connected ? cluster.nodes.filter(n => n.cloud === id) : []
    const regions = new Set<string>()
    const configured = id === 'aws' ? cfg.accounts.aws?.region : cfg.accounts.azure?.region
    if (configured) regions.add(configured)
    for (const s of mine) if (s.region) regions.add(s.region)
    for (const n of nodes) if (n.region) regions.add(n.region)
    const ready = nodes.filter(n => n.ready).length
    let status: CloudView['status'] = 'unknown'
    let statusNote = 'Cluster not connected'
    if (cluster.connected) {
      if (!nodes.length) [status, statusNote] = ['no_nodes', 'No nodes in the cluster']
      else if (ready === nodes.length) [status, statusNote] = ['healthy', nodes.length === 1 ? 'Its node is ready' : `All ${nodes.length} nodes ready`]
      else [status, statusNote] = ['degraded', `${nodes.length - ready} of ${nodes.length} nodes not ready`]
    }
    const priced = mine.filter(s => s.awsMtd != null)
    const mtd =
      id === 'aws'
        ? priced.length
          ? { inr: Math.round(priced.reduce((n, s) => n + (s.awsMtd ?? 0), 0)), note: `Estimate for ${priced.length === 1 ? "1 store's" : `${priced.length} stores'`} servers at list price; excludes the edge, S3, Route 53 and SES` }
          : { inr: null, note: 'No store has priced compute yet' }
        : (azureMtd ?? { inr: null, note: 'No Azure cost data in the database' })
    return {
      id,
      label: d.label,
      runs: d.runs,
      account: { label: d.account, value: (id === 'aws' ? cfg.accounts.aws?.account : cfg.accounts.azure?.subscription) ?? null },
      regions: [...regions].sort(),
      status,
      statusNote,
      nodes: cluster.connected ? { ready, total: nodes.length } : null,
      stores: mine.length,
      flagship: mine.some(s => s.flagship),
      mtd,
    }
  })
}

// ── Provisioning queue ───────────────────────────────────────────────────────────────────────────────────

export interface QueueJob {
  id: string
  tenantId: string
  slug: string
  name: string
  tenantStatus: string
  plan: string | null
  status: 'pending' | 'running' | 'failed'
  step: string
  stepLabel: string
  attempts: number
  lastError: string | null
  createdAt: string
  updatedAt: string
  stepStartedAt: string | null
  nextAttemptAt: string | null
  /** Sitting on one step past its bound plus the alert margin. */
  stuck: boolean
  stopped: boolean
  rolledBack: boolean
  canRetry: boolean
  canCancel: boolean
  /** Steps a retry may start from: the job's own, up to the current one. */
  retrySteps: { id: string; label: string }[]
}

interface QueueRow {
  id: string
  tenant_id: string
  slug: string
  display_name: string | null
  tenant_status: string
  plan: string | null
  status: string
  step: string
  attempts: number
  last_error: string | null
  created_at: Date | string
  updated_at: Date | string
  step_started_at: Date | string | null
  next_attempt_at: Date | string | null
  created_resources: Record<string, unknown> | null
  pipeline: StoredPipeline | null
  stopped: boolean
}

const iso = (v: Date | string | null) => (v == null ? null : new Date(v).toISOString())

export function toQueueJob(r: QueueRow, now = Date.now()): QueueJob {
  const def = pipelineOf(r.pipeline)
  const labels = new Map(def.jobs.flatMap(j => j.steps.map(s => [s.id as string, s.label])))
  const ids = flatSteps(def) as string[]
  const at = ids.indexOf(r.step)
  const live = r.status === 'pending' || r.status === 'running'
  const started = r.step_started_at ? new Date(r.step_started_at).getTime() : null
  const rolledBack = (r.created_resources as { rolledBack?: unknown } | null)?.rolledBack === true
  const stopped = !!r.stopped
  return {
    id: r.id,
    tenantId: r.tenant_id,
    slug: r.slug,
    name: r.display_name || r.slug,
    tenantStatus: r.tenant_status,
    plan: r.plan,
    status: (live ? r.status : 'failed') as QueueJob['status'],
    step: r.step,
    stepLabel: labels.get(r.step) ?? r.step,
    attempts: r.attempts,
    lastError: r.last_error,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    stepStartedAt: iso(r.step_started_at),
    nextAttemptAt: iso(r.next_attempt_at),
    stuck: live && started != null && now - started > stuckAfterMs(r.step),
    stopped,
    rolledBack,
    canRetry: r.status === 'failed' && !stopped && !rolledBack && r.tenant_status !== 'terminated',
    canCancel: live,
    retrySteps: at < 0 ? [] : ids.slice(0, at + 1).map(id => ({ id, label: labels.get(id) ?? id })),
  }
}

/** Each tenant's latest job when it is pending, running or failed (deprovisioned stores left out), newest first. */
export async function loadProvisioningQueue(now = Date.now()): Promise<QueueJob[]> {
  const res = await controlPlanePool().query<QueueRow>(
    `SELECT * FROM (
       SELECT DISTINCT ON (j.tenant_id) j.id, j.tenant_id, j.status, j.step, j.attempts, j.last_error, j.created_at, j.updated_at,
              j.step_started_at, j.next_attempt_at, j.created_resources, j.pipeline, ${stoppedSql('j')} AS stopped,
              t.slug, t.display_name, t.status AS tenant_status, p.slug AS plan
         FROM provisioning_jobs j
         JOIN tenants t ON t.id = j.tenant_id
         LEFT JOIN plans p ON p.id = t.plan_id
        ORDER BY j.tenant_id, j.created_at DESC
     ) latest
     WHERE status IN ('pending', 'running', 'failed') AND tenant_status <> 'terminated'
     ORDER BY (status = 'failed'), updated_at DESC`
  )
  return res.rows.map(r => toQueueJob(r, now))
}

// ── Capacity ─────────────────────────────────────────────────────────────────────────────────────────────

export interface CloudCapacity {
  cloud: CloudId
  /** Stores placed on this cloud (Jeffi Stores included); null without placements. */
  stores: number | null
  flagship: boolean
  quota: { label: string; limit: number | null; source: string | null; used: number | null; headroom: number | null }
  cpu: { allocatable: number; requested: number } | null
  memory: { allocatable: number; requested: number } | null
}

export interface CapacityView {
  clouds: CloudCapacity[]
  pool: { nodes: number; ready: number; capacity: number; stores: number } | null
}

export function capacityView(cfg: InfraConfig, cluster: ClusterState, stores?: StorePlacement[]): CapacityView {
  const clouds = (['aws', 'azure'] as CloudId[]).map(cloud => {
    const mine = stores?.filter(s => s.cloud === cloud)
    const nodes = cluster.connected ? cluster.nodes.filter(n => n.cloud === cloud) : null
    const used = nodes ? nodes.reduce((n, x) => n + x.cpu.capacity, 0) : null
    const q = cfg.quotas[cloud]
    return {
      cloud,
      stores: mine ? mine.length : null,
      flagship: !!mine?.some(s => s.flagship),
      quota: {
        label: cloud === 'aws' ? 'EC2 On-Demand vCPUs' : 'Azure VM vCPUs',
        limit: q.limit,
        source: q.source,
        used,
        headroom: q.limit != null && used != null ? q.limit - used : null,
      },
      cpu: nodes ? { allocatable: nodes.reduce((n, x) => n + x.cpu.allocatable, 0), requested: nodes.reduce((n, x) => n + x.cpu.requested, 0) } : null,
      memory: nodes ? { allocatable: nodes.reduce((n, x) => n + x.memory.allocatable, 0), requested: nodes.reduce((n, x) => n + x.memory.requested, 0) } : null,
    }
  })
  let pool: CapacityView['pool'] = null
  if (cluster.connected) {
    const poolNodes = cluster.nodes.filter(n => n.poolCapacity != null)
    const ready = poolNodes.filter(n => n.ready && !n.unschedulable)
    pool = { nodes: poolNodes.length, ready: ready.length, capacity: ready.reduce((n, x) => n + (x.poolCapacity ?? 0), 0), stores: cluster.poolStores.length }
  }
  return { clouds, pool }
}

// ── Summary (header KPIs on every tab) ───────────────────────────────────────────────────────────────────

export interface InfraSummary {
  /** Stores with infrastructure, Jeffi Stores included. */
  stores: number
  queue: { live: number; failed: number; stuck: number }
  /** Jeffi Stores' tenant row; null when there is none. */
  flagship: { id: string; name: string } | null
}

export async function loadSummary(queue: QueueJob[]): Promise<InfraSummary> {
  const r = await controlPlanePool()
    .query<{ n: number; flagship: { id: string; name: string } | null }>(
      `SELECT (SELECT count(*)::int FROM tenants t LEFT JOIN tenant_infra i ON i.tenant_id = t.id
                WHERE t.status <> 'terminated' AND 'store' = ANY(t.service_types) AND (i.tenant_id IS NOT NULL OR t.kind = 'flagship')) AS n,
              (SELECT json_build_object('id', t.id, 'name', COALESCE(t.display_name, t.slug)) FROM tenants t
                WHERE t.kind = 'flagship' AND t.status <> 'terminated' LIMIT 1) AS flagship`
    )
    .then(x => x.rows[0])
  return {
    stores: r?.n ?? 0,
    queue: { live: queue.filter(j => j.status !== 'failed').length, failed: queue.filter(j => j.status === 'failed').length, stuck: queue.filter(j => j.stuck).length },
    flagship: r?.flagship ?? null,
  }
}

export { getCluster }

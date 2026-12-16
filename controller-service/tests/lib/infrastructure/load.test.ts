import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))

const query = vi.hoisted(() => vi.fn())
const listTenants = vi.hoisted(() => vi.fn())
const costsFor = vi.hoisted(() => vi.fn())
// failQuery: a plain function, not the spy (vitest's spy reports a rejection it returns as unhandled even when handled).
const failQuery = vi.hoisted(() => ({ fn: null as null | (() => Promise<never>) }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: (...a: unknown[]) => (failQuery.fn ? failQuery.fn() : query(...a)) }) }))
vi.mock('@/lib/tenant-registry/tenants', () => ({ listTenants: (...a: unknown[]) => listTenants(...a) }))
vi.mock('@/lib/tenant-registry/provisioning', () => ({ stoppedSql: (j: string) => `STOPPED(${j})` }))
vi.mock('@/lib/compute/spec', () => ({ normalizeSpec: (x: unknown) => x }))
vi.mock('@controller/lib/provisioning/alerts', () => ({ stuckAfterMs: () => 45 * 60_000 }))
vi.mock('@controller/lib/infrastructure/cluster', () => ({ getCluster: vi.fn() }))
vi.mock('@controller/lib/ecom/cost', () => {
  const IST = 5.5 * 3_600_000
  return {
    costsFor: (...a: unknown[]) => costsFor(...a),
    istMonthStart: (now = new Date()) => {
      const ist = new Date(now.getTime() + IST)
      return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST)
    },
  }
})

import {
  cloudOfRegion, monthToDate, toQueueJob, groupStores, cloudViews, capacityView,
  loadAzureMtd, loadInfraConfig, loadProvisioningQueue, loadStorePlacements, loadSummary,
  type StorePlacement, type InfraConfig,
} from '@controller/lib/infrastructure/load'

describe('cloudOfRegion', () => {
  it.each([
    ['us-east-1', 'aws'],
    ['ap-south-1', 'aws'],
    ['us-gov-west-1', 'aws'],
    ['centralindia', 'azure'],
    ['eastus2', 'azure'],
    ['local', 'local'],
    ['LOCAL', 'local'],
    ['', 'unknown'],
    [null, 'unknown'],
    [undefined, 'unknown'],
    ['not a region!', 'unknown'],
  ])('%s -> %s', (r, c) => expect(cloudOfRegion(r as any)).toBe(c))
})

describe('monthToDate', () => {
  // August has 31 days: IST month runs 2026-07-31T18:30Z to 2026-08-31T18:30Z (744 h).
  const now = new Date('2026-08-16T12:00:00Z')
  it('is null without a monthly cost or an applied time', () => {
    expect(monthToDate(null, '2026-08-01T00:00:00Z', now)).toBeNull()
    expect(monthToDate(744, null, now)).toBeNull()
  })
  it('counts from the month start when applied earlier', () => {
    expect(monthToDate(744, '2026-06-01T00:00:00Z', now)).toBe(377.5)
  })
  it('counts from the applied time when applied mid-month', () => {
    expect(monthToDate(744, '2026-08-10T18:30:00Z', now)).toBe(137.5)
  })
  it('is zero when applied in the future', () => {
    expect(monthToDate(744, '2026-08-20T00:00:00Z', now)).toBe(0)
  })
  it('uses the IST month’s own length (November: 720 h, not October’s 744)', () => {
    // 2026-10-31T18:30Z (1 Nov IST) + 15 days.
    expect(monthToDate(720, '2026-06-01T00:00:00Z', new Date('2026-11-15T18:30:00Z'))).toBe(360)
  })
})

const NOW = new Date('2026-11-29T12:00:00Z').getTime()
const MIN = 60_000
const PIPE = {
  v: 2,
  jobs: [
    { id: 'a', label: 'A', steps: [{ id: 'preflight', label: 'Checks' }, { id: 'create_bucket', label: 'Bucket' }] },
    { id: 'b', label: 'B', steps: [{ id: 'activate', label: 'Go live' }] },
  ],
}
const row = (o: Record<string, unknown> = {}) =>
  ({
    id: 'j1', tenant_id: 't1', slug: 'acme', display_name: 'Acme', tenant_status: 'provisioning', plan: 'basic', status: 'running', step: 'create_bucket', attempts: 1,
    last_error: null, created_at: '2026-11-29T10:00:00Z', updated_at: new Date('2026-11-29T11:00:00Z'), step_started_at: new Date(NOW - 10 * MIN).toISOString(),
    next_attempt_at: null, created_resources: null, pipeline: PIPE, stopped: false, ...o,
  }) as any

describe('toQueueJob', () => {
  it('labels steps from the pinned pipeline and offers retry steps up to the current one', () => {
    const j = toQueueJob(row(), NOW)
    expect(j).toMatchObject({ id: 'j1', tenantId: 't1', slug: 'acme', name: 'Acme', step: 'create_bucket', stepLabel: 'Bucket', status: 'running', createdAt: '2026-11-29T10:00:00.000Z', updatedAt: '2026-11-29T11:00:00.000Z', nextAttemptAt: null })
    expect(j.retrySteps).toEqual([{ id: 'preflight', label: 'Checks' }, { id: 'create_bucket', label: 'Bucket' }])
  })

  it('marks a live job stuck only past the stuck bound', () => {
    expect(toQueueJob(row({ step_started_at: new Date(NOW - 46 * MIN).toISOString() }), NOW).stuck).toBe(true)
    expect(toQueueJob(row({ step_started_at: new Date(NOW - 44 * MIN).toISOString() }), NOW).stuck).toBe(false)
    expect(toQueueJob(row({ status: 'pending', step_started_at: new Date(NOW - 90 * MIN).toISOString() }), NOW).stuck).toBe(true)
    expect(toQueueJob(row({ status: 'failed', step_started_at: new Date(NOW - 90 * MIN).toISOString() }), NOW).stuck).toBe(false)
    expect(toQueueJob(row({ step_started_at: null }), NOW).stuck).toBe(false)
  })

  it('allows retry only for a failed, unstopped, not rolled back job of a live store', () => {
    const failed = { status: 'failed' }
    expect(toQueueJob(row(failed), NOW)).toMatchObject({ canRetry: true, canCancel: false })
    expect(toQueueJob(row({ ...failed, stopped: true }), NOW)).toMatchObject({ canRetry: false, stopped: true })
    expect(toQueueJob(row({ ...failed, created_resources: { rolledBack: true } }), NOW)).toMatchObject({ canRetry: false, rolledBack: true })
    expect(toQueueJob(row({ ...failed, tenant_status: 'terminated' }), NOW).canRetry).toBe(false)
  })

  it('allows cancel for pending and running jobs, and shows any other status as failed', () => {
    expect(toQueueJob(row({ status: 'pending' }), NOW)).toMatchObject({ canCancel: true, canRetry: false, status: 'pending' })
    expect(toQueueJob(row({ status: 'running' }), NOW)).toMatchObject({ canCancel: true, status: 'running' })
    expect(toQueueJob(row({ status: 'done' }), NOW)).toMatchObject({ canCancel: false, status: 'failed' })
  })

  it('uses the legacy pipeline when none is pinned, and tolerates an unknown step', () => {
    const j = toQueueJob(row({ pipeline: null, step: 'preflight', display_name: null }), NOW)
    expect(j.stepLabel).toBe('Preflight checks')
    expect(j.name).toBe('acme')
    expect(j.retrySteps).toEqual([{ id: 'preflight', label: 'Preflight checks' }])
    const u = toQueueJob(row({ step: 'mystery' }), NOW)
    expect(u.stepLabel).toBe('mystery')
    expect(u.retrySteps).toEqual([])
  })
})

const store = (o: Partial<StorePlacement> = {}): StorePlacement => ({
  id: 's1', slug: 'acme', name: 'Acme', status: 'active', plan: 'basic', cloud: 'aws', region: 'us-east-1', placement: 'pool', database: 'node', bucket: null,
  nodes: null, pods: null, jobStatus: null, awsMonth: null, awsMtd: null, flagship: false, ...o,
})
const node = (o: Record<string, unknown> = {}) =>
  ({ name: 'n', cloud: 'aws', role: 'edge', tenant: null, instanceType: null, region: null, zone: null, ready: true, unschedulable: false, kubelet: null, createdAt: null,
    cpu: { capacity: 2, allocatable: 2, requested: 1, used: null }, memory: { capacity: 4, allocatable: 4, requested: 1, used: null }, pods: { running: 0, capacity: 10 }, poolCapacity: null, ...o }) as any
const connected = (nodes: any[] = [], extra: Record<string, unknown> = {}) =>
  ({ connected: true, name: 'k3s-main', mode: 'in-cluster', server: 's', version: null, at: '', nodes, storeNodes: {}, storePods: {}, poolStores: [], metrics: false, ...extra }) as any
const offline = { connected: false, reason: 'no', kubeconfig: null } as any

describe('groupStores', () => {
  afterEach(() => {
    delete process.env.INFRA_CLUSTER_NAME
  })

  it('orders groups aws, azure, local and labels local as a local database', () => {
    const stores = [store({ id: '1', cloud: 'local', region: 'local' }), store({ id: '2', cloud: 'azure', region: 'centralindia' }), store({ id: '3' })]
    const g = groupStores(stores, connected())
    expect(g.map(x => x.cloud)).toEqual(['aws', 'azure', 'local'])
    expect(g[0].cluster).toBe('k3s-main')
    expect(g[2].cluster).toBe('local database')
  })

  it('groups by region and sorts regions within a cloud', () => {
    const g = groupStores([store({ id: '1', region: 'us-west-2' }), store({ id: '2', region: 'ap-south-1' }), store({ id: '3', region: 'us-west-2' })], connected())
    expect(g.map(x => [x.region, x.stores.length])).toEqual([['ap-south-1', 1], ['us-west-2', 2]])
  })

  it('names the cluster from INFRA_CLUSTER_NAME, else jeffi, when not connected', () => {
    expect(groupStores([store()], offline)[0].cluster).toBe('jeffi')
    process.env.INFRA_CLUSTER_NAME = 'edge-x'
    expect(groupStores([store()], offline)[0].cluster).toBe('edge-x')
  })
})

const CFG: InfraConfig = {
  accounts: { aws: { account: '1234', region: 'us-east-1' }, azure: { subscription: 'sub-1', region: 'centralindia' } },
  quotas: { aws: { limit: 32, source: 'cfg' }, azure: { limit: null, source: null } },
}

describe('cloudViews', () => {
  it('is unknown with no node counts when the cluster is not connected', () => {
    const [aws, azure] = cloudViews(CFG, [], offline)
    expect(aws).toMatchObject({ id: 'aws', status: 'unknown', statusNote: 'Cluster not connected', nodes: null, account: { label: 'Account', value: '1234' } })
    expect(azure).toMatchObject({ id: 'azure', account: { label: 'Subscription', value: 'sub-1' } })
  })

  it('is healthy, degraded or without nodes from the node list', () => {
    const [aws, azure] = cloudViews(CFG, [], connected([node({ name: 'a' }), node({ name: 'b' })]))
    expect(aws).toMatchObject({ status: 'healthy', statusNote: 'All 2 nodes ready', nodes: { ready: 2, total: 2 } })
    expect(azure).toMatchObject({ status: 'no_nodes', nodes: { ready: 0, total: 0 } })
    expect(cloudViews(CFG, [], connected([node()]))[0].statusNote).toBe('Its node is ready')
    const [deg] = cloudViews(CFG, [], connected([node(), node({ ready: false })]))
    expect(deg).toMatchObject({ status: 'degraded', statusNote: '1 of 2 nodes not ready' })
  })

  it('unions configured, store and node regions, sorted', () => {
    const [aws] = cloudViews(CFG, [store({ region: 'us-west-2' })], connected([node({ region: 'eu-west-1' })]))
    expect(aws.regions).toEqual(['eu-west-1', 'us-east-1', 'us-west-2'])
    expect(aws.stores).toBe(1)
  })

  it('sums AWS month-to-date estimates and says Azure has no cost data', () => {
    const [aws, azure] = cloudViews(CFG, [store({ id: '1', awsMtd: 100.4 }), store({ id: '2', awsMtd: 50.4 }), store({ id: '3' })], offline)
    expect(aws.mtd.inr).toBe(151)
    expect(aws.mtd.note).toContain('Estimate for 2 stores')
    expect(azure.mtd).toEqual({ inr: null, note: 'No Azure cost data in the database' })
    expect(cloudViews(CFG, [store()], offline)[0].mtd).toEqual({ inr: null, note: 'No store has priced compute yet' })
  })
})

describe('capacityView', () => {
  it('computes quota headroom as limit minus AWS node cpu capacity', () => {
    const v = capacityView(CFG, connected([node({ cpu: { capacity: 2, allocatable: 1.8, requested: 1, used: null } }), node({ cpu: { capacity: 4, allocatable: 3.6, requested: 2, used: null } }), node({ cloud: 'azure', cpu: { capacity: 8, allocatable: 8, requested: 0, used: null } })]))
    const aws = v.clouds[0]
    expect(aws.quota).toMatchObject({ label: 'EC2 On-Demand vCPUs', limit: 32, used: 6, headroom: 26 })
    expect(aws.cpu!.allocatable).toBeCloseTo(5.4, 9)
    expect(aws.cpu!.requested).toBe(3)
    expect(v.clouds[1].quota).toMatchObject({ used: 8, limit: null, headroom: null })
  })

  it('has no usage, cpu or pool when not connected', () => {
    const v = capacityView(CFG, offline)
    expect(v.clouds[0]).toMatchObject({ cpu: null, memory: null, quota: { used: null, headroom: null } })
    expect(v.pool).toBeNull()
  })

  it('counts pool seats only from ready, schedulable pool nodes', () => {
    const v = capacityView(CFG, connected([
      node({ name: 'p1', poolCapacity: 3 }),
      node({ name: 'p2', poolCapacity: 2 }),
      node({ name: 'p3', poolCapacity: 3, unschedulable: true }),
      node({ name: 'p4', poolCapacity: 3, ready: false }),
      node({ name: 'x' }),
    ], { poolStores: ['a', 'b'] }))
    expect(v.pool).toEqual({ nodes: 4, ready: 2, capacity: 5, stores: 2 })
  })
})

describe('loadInfraConfig', () => {
  beforeEach(() => query.mockReset())
  const rows = (r: Record<string, string>) => query.mockResolvedValue({ rows: Object.entries(r).map(([key, value]) => ({ key, value })) })

  it('lets the env quota win and names the source', async () => {
    rows({ ec2_vcpu_quota: '32' })
    const c = await loadInfraConfig({ EC2_VCPU_QUOTA: '64' } as any)
    expect(c.quotas.aws.limit).toBe(64)
    expect(c.quotas.aws.source).toContain('EC2_VCPU_QUOTA')
  })

  it('falls back to platform_infra for quotas and accounts', async () => {
    rows({
      ec2_vcpu_quota: '32',
      azure_vcpu_quota: '10',
      cloud_accounts: JSON.stringify({ aws: { account: '999', region: 'ap-south-1' }, azure: { subscription: 's', region: 'eastus2', resourceGroup: 'rg' } }),
    })
    const c = await loadInfraConfig({} as any)
    expect(c.quotas.aws).toEqual({ limit: 32, source: 'platform_infra.ec2_vcpu_quota' })
    expect(c.quotas.azure).toEqual({ limit: 10, source: 'platform_infra.azure_vcpu_quota' })
    expect(c.accounts.aws).toEqual({ account: '999', region: 'ap-south-1' })
    expect(c.accounts.azure).toEqual({ subscription: 's', region: 'eastus2', resourceGroup: 'rg' })
  })

  it('ignores a non-positive env quota and bad account JSON', async () => {
    rows({ cloud_accounts: '{nope', ec2_vcpu_quota: '16' })
    const c = await loadInfraConfig({ EC2_VCPU_QUOTA: '0', AWS_ACCOUNT_ID: 'env-acct' } as any)
    expect(c.quotas.aws.limit).toBe(16)
    expect(c.accounts.aws).toEqual({ account: 'env-acct', region: 'us-east-1' })
  })

  it('uses defaults when the query fails', async () => {
    failQuery.fn = () => Promise.reject(new Error('db down'))
    const c = await loadInfraConfig({} as any)
    expect(c.accounts.aws?.region).toBe('us-east-1')
    expect(c.accounts.azure?.region).toBe('centralindia')
    expect(c.quotas).toEqual({ aws: { limit: null, source: null }, azure: { limit: null, source: null } })
    failQuery.fn = null
  })
})

describe('loadProvisioningQueue', () => {
  beforeEach(() => query.mockReset())

  it('maps rows through toQueueJob and filters terminated tenants and finished jobs in SQL', async () => {
    query.mockResolvedValue({ rows: [row({ status: 'failed' })] })
    const q = await loadProvisioningQueue(NOW)
    expect(q).toHaveLength(1)
    expect(q[0]).toMatchObject({ id: 'j1', status: 'failed', canRetry: true, stepLabel: 'Bucket' })
    const sql = String(query.mock.calls[0][0])
    expect(sql).toContain("status IN ('pending', 'running', 'failed')")
    expect(sql).toContain("tenant_status <> 'terminated'")
    expect(sql).toContain('DISTINCT ON (j.tenant_id)')
    expect(sql).toContain('STOPPED(j)')
  })
})

describe('loadStorePlacements', () => {
  const now = new Date('2026-08-16T12:00:00Z')
  const t = (o: Record<string, unknown>) => ({ id: 'x', slug: 'x', display_name: null, status: 'active', plan: 'basic', region: null, rds_endpoint: null, s3_bucket: null, ec2_target: null, ec2_instance_id: null, applied: null, applied_at: null, job_status: null, ...o })
  const rowsIn = [
    t({ id: 'old', slug: 'old', status: 'terminated', region: 'us-east-1' }),
    t({ id: 'bare', slug: 'bare' }),
    t({ id: 'acme', slug: 'acme', display_name: 'Acme', region: 'us-east-1', s3_bucket: 'b', applied: { node: { placement: 'pool' }, db: { mode: 'node' } }, applied_at: '2026-08-10T18:30:00Z' }),
    t({ id: 'az', slug: 'az', region: 'centralindia', rds_endpoint: 'pg', ec2_instance_id: 'i-1' }),
    t({ id: 'poolish', slug: 'poolish', region: 'us-east-1', ec2_target: 'pool' }),
  ]
  beforeEach(() => {
    listTenants.mockReset().mockResolvedValue(rowsIn)
    costsFor.mockReset().mockResolvedValue({ acme: { awsMonth: 744 }, az: { awsMonth: 500 } })
  })

  it('leaves out terminated and infrastructure-less stores and asks for stores only', async () => {
    const out = await loadStorePlacements(offline, now)
    expect(listTenants).toHaveBeenCalledWith({ product: 'store' })
    expect(out.map(s => s.id)).toEqual(['acme', 'az', 'poolish'])
  })

  it('lists Jeffi Stores like any store: on its tenant cloud and region, in the platform namespace, Postgres on the core node', async () => {
    listTenants.mockResolvedValue([t({ id: 'p', slug: 'platform', kind: 'flagship', cloud: 'azure' })])
    const [p] = await loadStorePlacements(offline, now, 'centralindia')
    expect(p).toMatchObject({ id: 'p', cloud: 'azure', region: 'centralindia', placement: 'platform', database: 'node', flagship: true })
  })

  it('without a cluster: placement from the spec or ec2 target, no nodes or pods', async () => {
    const out = await loadStorePlacements(offline, now)
    const by = Object.fromEntries(out.map(s => [s.id, s]))
    expect(by.acme).toMatchObject({ name: 'Acme', placement: 'pool', database: 'node', cloud: 'aws', nodes: null, pods: null })
    expect(by.az).toMatchObject({ placement: 'dedicated', database: 'dedicated', cloud: 'azure' })
    expect(by.poolish.placement).toBe('pool')
  })

  it('prices only AWS stores and prorates month-to-date', async () => {
    const by = Object.fromEntries((await loadStorePlacements(offline, now)).map(s => [s.id, s]))
    expect(by.acme).toMatchObject({ awsMonth: 744, awsMtd: 137.5 })
    expect(by.az).toMatchObject({ awsMonth: null, awsMtd: null })
  })

  it('with a cluster: nodes, pods and pool placement come from the cluster', async () => {
    const c = connected([], { storeNodes: { acme: ['n1'], poolish: ['n2'] }, storePods: { acme: { ready: 2, total: 2 }, poolish: { ready: 1, total: 1 } }, poolStores: ['poolish'] })
    const by = Object.fromEntries((await loadStorePlacements(c, now)).map(s => [s.id, s]))
    expect(by.acme).toMatchObject({ placement: 'dedicated', nodes: ['n1'], pods: { ready: 2, total: 2 } })
    expect(by.poolish.placement).toBe('pool')
    expect(by.az).toMatchObject({ nodes: [], pods: { ready: 0, total: 0 } })
  })
})

describe('loadSummary', () => {
  it('counts stores and splits the queue into live, failed and stuck', async () => {
    query.mockReset().mockResolvedValue({ rows: [{ n: 7, flagship: { id: 'p', name: 'Jeffi Stores' } }] })
    const q = [toQueueJob(row({ step_started_at: new Date(NOW - 60 * MIN).toISOString() }), NOW), toQueueJob(row({ status: 'failed' }), NOW), toQueueJob(row({ status: 'pending' }), NOW)]
    expect(await loadSummary(q)).toEqual({ stores: 7, queue: { live: 2, failed: 1, stuck: 1 }, flagship: { id: 'p', name: 'Jeffi Stores' } })
  })
})

describe('loadAzureMtd', () => {
  const now = new Date('2026-12-10T06:00:00Z')
  beforeEach(() => query.mockReset())

  it('sums this month’s Azure bills from platform_costs', async () => {
    query.mockResolvedValue({ rows: [{ inr: '4200.4', n: 12, last_day: '2026-12-09' }] })
    const out = await loadAzureMtd(now)
    expect(out.inr).toBe(4200)
    expect(out.note).toContain('2026-12-09')
    expect(query.mock.calls[0][1]).toEqual(['2026-12-01'])
  })

  it('says so when there are no rows or the query fails', async () => {
    query.mockResolvedValue({ rows: [{ inr: null, n: 0, last_day: null }] })
    expect(await loadAzureMtd(now)).toEqual({ inr: null, note: 'No Azure cost data in the database' })
    failQuery.fn = () => Promise.reject(new Error('down'))
    try {
      expect((await loadAzureMtd(now)).inr).toBeNull()
    } finally {
      failQuery.fn = null
    }
  })
})

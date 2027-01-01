// k8s compute paths of the provisioning engine: preflight, verify_serving, rollback/deprovision safety
// (never touch a shared node) and plan-change reconcile (errors recorded, retried or terminal).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StubProvisioningProvider } from '@controller/lib/provisioning/stub-provider'

vi.mock('server-only', () => ({}))

const reg = {
  getTenant: vi.fn(),
  getProvisioningJob: vi.fn(),
  updateProvisioningJob: vi.fn(),
  setTenantStatus: vi.fn(),
  writeTenantInfra: vi.fn(),
  writeTenantEc2: vi.fn(),
  clearTenantInfra: vi.fn(),
  clearTenantCache: vi.fn(),
  getDraft: vi.fn(),
  controlPlanePool: vi.fn(),
}
vi.mock('@/lib/tenant-registry', () => reg)
const lifecycle = vi.hoisted(() => ({ clearTenantEc2Instance: vi.fn() }))
vi.mock('@/lib/tenant-registry/lifecycle', () => lifecycle)
vi.mock('@/lib/tenant-registry/custom-domains', () => ({ listCustomDomains: vi.fn().mockResolvedValue([]), routedCustomDomains: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/tenancy/tenant-backup-store', () => ({ getTenantBackup: vi.fn(), putTenantBackup: vi.fn() }))
const poolAuto = vi.hoisted(() => ({ ensurePoolInstance: vi.fn(), deletePoolIfEmpty: vi.fn() }))
vi.mock('@controller/lib/tenancy/pool-autoscale', () => poolAuto)
const alerts = vi.hoisted(() => ({ alertProvisioningFailure: vi.fn() }))
vi.mock('@controller/lib/provisioning/alerts', () => alerts)
vi.mock('@/lib/shipping/delhivery', () => ({
  deactivateDelhiveryPickupLocation: vi.fn().mockResolvedValue({ ok: true }),
}))

const k8s = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), apply: vi.fn(), remove: vi.fn() }))
vi.mock('@/lib/k8s/client', () => k8s)
const ec2 = vi.hoisted(() => ({
  runInstance: vi.fn(),
  describeInstanceName: vi.fn(),
  describeTenantDbVolume: vi.fn().mockResolvedValue(null),
  attachVolume: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/ec2-client', () => ec2)
const launch = vi.hoisted(() => ({ assertServerLaunch: vi.fn() }))
vi.mock('@controller/lib/provisioning/launch-check', () => launch)
const http = vi.hoisted(() => ({ internalRequest: vi.fn() }))
vi.mock('@/lib/shared/internal-http', () => http)
vi.mock('@/lib/auth/plan-gate', () => ({ getTenantPlan: vi.fn(async () => ({ plan: 'basic', scopes: new Set(['orders:read', 'merchant_sync:read']) })) }))
const studios = vi.hoisted(() => ({
  getStudioSession: vi.fn(async (): Promise<any> => null),
  studioSiteForTenant: vi.fn(),
  markStudioInstalled: vi.fn(),
  buildRunning: (s: { status: string }) => s.status === 'building',
}))
vi.mock('@controller/lib/site-studio/sessions', () => studios)
const themes = vi.hoisted(() => ({ openThemeStudio: vi.fn(), applyTheme: vi.fn() }))
vi.mock('@controller/lib/site-studio/themes', () => themes)
const setup = vi.hoisted(() => ({ savedDesign: vi.fn(), startSavedDesign: vi.fn(), setupSiteAllowed: vi.fn() }))
vi.mock('@controller/lib/site-studio/setup', () => setup)

const seed = vi.hoisted(() => ({ seedTenantData: vi.fn(), seedStudioCatalog: vi.fn() }))
vi.mock('@controller/lib/provisioning/seed', () => seed)

const TENANT = { id: 't-1', slug: 'acme', plan: 'basic', status: 'active', rds_endpoint: 'db', ec2_instance_id: null }
const job = (over: any = {}) => ({
  id: 'job-1',
  tenant_id: 't-1',
  step: 'preflight',
  status: 'pending',
  attempts: 0,
  created_resources: {},
  ...over,
})
const lastResources = () => {
  const c = reg.updateProvisioningJob.mock.calls
  return c.length ? c[c.length - 1][1].created_resources : null
}
const readyNode = (labels: Record<string, string>) => ({
  metadata: { labels },
  status: { conditions: [{ type: 'Ready', status: 'True' }] },
  spec: {},
})

let deployment: any
beforeEach(() => {
  vi.clearAllMocks()
  reg.getTenant.mockResolvedValue({ ...TENANT })
  reg.getProvisioningJob.mockResolvedValue(null)
  for (const f of [
    reg.updateProvisioningJob,
    reg.setTenantStatus,
    reg.writeTenantInfra,
    reg.writeTenantEc2,
    reg.clearTenantInfra,
    lifecycle.clearTenantEc2Instance,
    alerts.alertProvisioningFailure,
    poolAuto.deletePoolIfEmpty,
  ])
    f.mockResolvedValue(undefined)
  reg.controlPlanePool.mockReturnValue({ query: vi.fn().mockResolvedValue({ rows: [] }) })
  reg.getDraft.mockResolvedValue(null)
  setup.savedDesign.mockResolvedValue(null)
  setup.startSavedDesign.mockResolvedValue(true)
  setup.setupSiteAllowed.mockResolvedValue('any')
  k8s.remove.mockResolvedValue(undefined)
  k8s.apply.mockResolvedValue(undefined)
  deployment = null
  k8s.get.mockImplementation(async (kind: string) => (kind === 'Deployment' ? deployment : null))
  k8s.list.mockImplementation(async (kind: string) =>
    kind === 'Node'
      ? [readyNode({ 'jeffi.io/pool': 'basic', 'jeffi.io/pool-capacity': '3' })]
      : kind === 'Deployment' && deployment
        ? ['acme-controller-service', 'acme-messaging-service', 'acme-document-service'].map(name => ({ ...deployment, metadata: { name } }))
        : []
  )
  process.env.PROVISIONING_COMPUTE = 'k8s'
  process.env.CLUSTER_INGRESS_IP = '198.51.100.7'
  process.env.RDS_MASTER_PASSWORD = 'pw'
  process.env.K8S_SERVER_URL = 'https://k:6443'
  process.env.K8S_NODE_AMI_ID = 'ami-1'
  process.env.K8S_NODE_SECURITY_GROUP = 'sg-1'
})
afterEach(() => {
  for (const k of [
    'PROVISIONING_COMPUTE',
    'CLUSTER_INGRESS_IP',
    'RDS_MASTER_PASSWORD',
    'TENANT_APP_TARGET_IP',
    'PROVISIONING_PROVIDER',
    'K8S_SERVER_URL',
    'K8S_NODE_AMI_ID',
    'K8S_NODE_SECURITY_GROUP',
  ])
    delete process.env[k]
})

describe('preflight (k8s)', () => {
  it('does not need TENANT_APP_TARGET_IP, even when the env still points at the flagship', async () => {
    process.env.TENANT_APP_TARGET_IP = '52.20.193.62'
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob(job() as any, new StubProvisioningProvider(0))).toBe('pending')
    // A Basic store's database is on its own server: the pinned pipeline goes there first.
    expect(reg.updateProvisioningJob.mock.calls.some(c => c[1].step === 'launch_server')).toBe(true)
  })

  it('asks AWS for the store\'s server first, and stops there when it would be refused', async () => {
    process.env.PROVISIONING_PROVIDER = 'aws'
    launch.assertServerLaunch.mockRejectedValueOnce(new Error("preflight: the store's server can't be launched: UnauthorizedOperation"))
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob(job() as any, new StubProvisioningProvider(0))).toBe('failed')
    expect(launch.assertServerLaunch).toHaveBeenCalledTimes(1)
    expect(reg.updateProvisioningJob.mock.calls.some(c => c[1].step === 'launch_server')).toBe(false)
  })

  describe('the AI design the owner saved', () => {
    const saved = { id: 's-2', status: 'direction', direction: { id: 'd-1', name: 'Warm Studio' }, pages: {}, progress: null }
    beforeEach(() => {
      process.env.PROVISIONING_PROVIDER = 'aws'
      reg.controlPlanePool.mockReturnValue({ query: vi.fn(async (sql: string) => ({ rows: sql.includes('owner_tenants') ? [{ owner_id: 'o-1' }] : [] })) })
      reg.getDraft.mockResolvedValue({ data: { site: { mode: 'ai', description: 'Handmade candles and soaps' } } })
      studios.studioSiteForTenant.mockResolvedValue(null)
      setup.savedDesign.mockResolvedValue(saved)
    })

    it('starts with the setup, and a start that fails never stops it', async () => {
      setup.startSavedDesign.mockRejectedValue(new Error('db down'))
      const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
      expect(await advanceProvisioningJob(job() as any, new StubProvisioningProvider(0))).toBe('pending')
      expect(setup.startSavedDesign).toHaveBeenCalledWith(saved)
      expect(reg.updateProvisioningJob.mock.calls.some(c => c[1].step === 'launch_server')).toBe(true)
    })

    it('is not started for a store coming back from a backup, or once a ready-made theme is chosen', async () => {
      const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
      await advanceProvisioningJob(job({ created_resources: { restoreFromKey: 'backups/acme.dump' } }) as any, new StubProvisioningProvider(0))
      reg.getDraft.mockResolvedValue({ data: { site: { mode: 'theme' } } })
      await advanceProvisioningJob(job() as any, new StubProvisioningProvider(0))
      expect(setup.startSavedDesign).not.toHaveBeenCalled()
    })
  })

  it('requires CLUSTER_INGRESS_IP', async () => {
    delete process.env.CLUSTER_INGRESS_IP
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob(job() as any, new StubProvisioningProvider(0))).toBe('failed')
  })
})

describe('verify_serving (k8s)', () => {
  it('waits on pod readiness by time, not by a 6-tick count', async () => {
    process.env.PROVISIONING_PROVIDER = 'aws'
    deployment = { status: { readyReplicas: 0 } }
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    const res = { computeMode: 'k8s', verifyAttempts: 10, verifyStartedAt: Date.now() - 60_000 }
    expect(
      await advanceProvisioningJob(job({ step: 'verify_serving', created_resources: res }) as any, null as any)
    ).toBe('pending')
    deployment = { status: { readyReplicas: 1 } }
    await advanceProvisioningJob(job({ step: 'verify_serving', created_resources: res }) as any, null as any)
    expect(reg.updateProvisioningJob.mock.calls.some(c => c[1].step === 'activate')).toBe(true)
  })
})

describe('connect_crons (k8s)', () => {
  const pinned = async () => {
    const { buildPipeline } = await import('@controller/lib/provisioning/pipeline')
    return buildPipeline({ db: { mode: 'node' } }, 'basic', { engine: 'k8s', provider: 'aws', restore: false, seed: false })
  }
  const cronJob = async (over: any = {}) =>
    job({ step: 'connect_crons', step_started_at: new Date().toISOString(), pipeline: await pinned(), created_resources: { computeMode: 'k8s' }, ...over })
  const answer = (status: number, body: object) => http.internalRequest.mockResolvedValue({ status, ok: status < 300, body: JSON.stringify(body) })
  const healthy = { ok: true, tenant: 'acme', db: 'ok', messaging: 'ok', documents: 'ok' }

  beforeEach(() => {
    process.env.PROVISIONING_PROVIDER = 'aws'
    process.env.CRON_SECRET = 's3cret'
    process.env.CRON_STORE_BASE = 'http://{slug}-{service}.tenant-{slug}.svc.cluster.local:3000'
  })
  afterEach(() => {
    delete process.env.CRON_SECRET
    delete process.env.CRON_STORE_BASE
  })

  it('runs on k8s after go-live, before the AI site build', async () => {
    const { flatSteps } = await import('@controller/lib/provisioning/pipeline')
    expect(flatSteps(await pinned()).slice(-3)).toEqual(['activate', 'connect_crons', 'build_site'])
  })

  it('pings the store admin where the fan-out will, records its jobs and moves on to the site build', async () => {
    answer(200, healthy)
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob((await cronJob()) as any, null as any)).toBe('pending')
    expect(reg.updateProvisioningJob.mock.calls.some(c => c[1].step === 'build_site')).toBe(true)
    expect(http.internalRequest).toHaveBeenCalledWith('http://acme-admin-service.tenant-acme.svc.cluster.local:3000/api/cron/ping', {
      host: 'acme.jeffistores.in',
      headers: { Authorization: 'Bearer s3cret' },
      timeoutMs: 10_000,
    })
    expect(lastResources().cronJobs).toEqual(expect.arrayContaining(['cancel_stale_orders', 'merchant_sync', 'gmc_reports']))
    expect(lastResources().cronJobs).not.toContain('amazon_sync')
    expect(lastResources().cronPing).toMatchObject({ ok: true, status: 200 })
  })

  it('waits while the store is unreachable, then warns and alerts instead of failing', async () => {
    answer(401, { error: 'Unauthorized' })
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob((await cronJob()) as any, null as any)).toBe('pending')
    expect(lastResources().stepDetail).toMatch(/HTTP 401.*CRON_SECRET/)
    // Past the step's timeout, on its last attempt: a warning and an alert, never a rollback.
    const late = await cronJob({ step_started_at: new Date(Date.now() - 6 * 60_000).toISOString(), created_resources: { computeMode: 'k8s', stepErrors: 3 } })
    expect(await advanceProvisioningJob(late as any, null as any)).toBe('pending')
    expect(alerts.alertProvisioningFailure).toHaveBeenCalledWith('acme', 'cron_connect', expect.stringContaining('HTTP 401'), 't-1')
    expect(k8s.remove).not.toHaveBeenCalled()
    expect(reg.updateProvisioningJob.mock.calls.some(c => c[1].status === 'failed')).toBe(false)
  })

  it('a failing backend on the store counts as unreachable', async () => {
    answer(200, { ...healthy, ok: false, messaging: 'error' })
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob((await cronJob()) as any, null as any)).toBe('pending')
    expect(lastResources().stepDetail).toMatch(/messaging check failed/)
  })

  it('skips a store still on the old all-in-one app, and the stub provider', async () => {
    reg.controlPlanePool.mockReturnValue({
      query: vi.fn(async (sql: string) => ({ rows: sql.includes("applied->>'layout'") ? [{ tenant_id: 't-1', layout: null }] : [] })),
    })
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob((await cronJob()) as any, null as any)).toBe('pending')
    delete process.env.PROVISIONING_PROVIDER
    expect(await advanceProvisioningJob((await cronJob()) as any, null as any)).toBe('pending')
    expect(http.internalRequest).not.toHaveBeenCalled()
  })
})

describe('build_site (k8s)', () => {
  const session = { id: 's-1', direction: { id: 'theme:minimalist.mono-ink', name: 'Minimalist · Mono Ink' }, pages: { 'store:home': {} }, theme: {}, brief: null, plan: null, free_used_at: null }
  const siteJob = async (seed = false) => {
    const { buildPipeline } = await import('@controller/lib/provisioning/pipeline')
    const pipeline = buildPipeline({ db: { mode: 'node' } }, 'basic', { engine: 'k8s', provider: 'aws', restore: false, seed })
    return job({ step: 'build_site', step_started_at: new Date().toISOString(), pipeline, created_resources: { computeMode: 'k8s' } })
  }

  beforeEach(() => {
    process.env.PROVISIONING_PROVIDER = 'aws'
    process.env.CRON_SECRET = 's3cret'
    process.env.CRON_STORE_BASE = 'http://{slug}-{service}.tenant-{slug}.svc.cluster.local:3000'
    reg.controlPlanePool.mockReturnValue({ query: vi.fn(async (sql: string) => ({ rows: sql.includes('owner_tenants') ? [{ owner_id: 'o-1' }] : [] })) })
    studios.markStudioInstalled.mockResolvedValue(undefined)
    studios.getStudioSession.mockResolvedValue(session)
    themes.openThemeStudio.mockResolvedValue({ ok: true, session: { id: 's-1', pages: {} } })
    themes.applyTheme.mockResolvedValue({ ok: true, session })
    http.internalRequest.mockResolvedValue({ status: 200, ok: true, body: JSON.stringify({ build: { status: 'running', step: 'Installing your site' } }) })
  })
  afterEach(() => {
    delete process.env.CRON_SECRET
    delete process.env.CRON_STORE_BASE
  })

  it('the default: applies the default theme to the owner’s studio once, then installs it as a studio site', async () => {
    reg.getDraft.mockResolvedValue({ data: { site: { mode: 'theme', description: 'Handmade candles and soaps' } } })
    studios.studioSiteForTenant.mockResolvedValueOnce(null).mockResolvedValue(session)
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob((await siteJob()) as any, null as any)).toBe('pending')
    expect(themes.applyTheme).toHaveBeenCalledWith(expect.objectContaining({ id: 's-1' }), 'minimalist.mono-ink')
    const [url, req] = http.internalRequest.mock.calls[0]
    expect(url).toContain('/api/cron/site-build')
    expect(JSON.parse(req.body).studio).toMatchObject({ pages: session.pages, style: 'Minimalist · Mono Ink' })
    expect(studios.markStudioInstalled).toHaveBeenCalledWith('s-1', 't-1', false)
    // The next tick finds the theme's site in the studio: sent as it is, never applied again.
    themes.applyTheme.mockClear()
    await advanceProvisioningJob((await siteJob()) as any, null as any)
    expect(themes.applyTheme).not.toHaveBeenCalled()
    expect(http.internalRequest).toHaveBeenCalledTimes(2)
  })

  it('the saved AI design: waits while it is built, resumes one that stopped, then gives up for the store’s standard pages', async () => {
    reg.getDraft.mockResolvedValue({ data: { site: { mode: 'ai', description: 'Handmade candles and soaps' } } })
    studios.studioSiteForTenant.mockResolvedValue(null)
    const progress = { done: ['store:home', 'store:about'], total: 9 }
    setup.savedDesign.mockResolvedValue({ id: 's-2', status: 'building', progress, pages: {} })
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    expect(await advanceProvisioningJob((await siteJob()) as any, null as any)).toBe('pending')
    expect(setup.startSavedDesign).not.toHaveBeenCalled()
    expect(lastResources().stepDetail).toBe('Designing your site: 2 of 9 pages')

    setup.savedDesign.mockResolvedValue({ id: 's-2', status: 'failed', error: 'timed out', progress, pages: {} })
    await advanceProvisioningJob((await siteJob()) as any, null as any)
    expect(setup.startSavedDesign).toHaveBeenCalledTimes(1)
    expect(lastResources().designRuns).toBe(1)

    // AI unreachable: nothing started, so it does not count as a run.
    setup.startSavedDesign.mockResolvedValue(false)
    await advanceProvisioningJob((await siteJob()) as any, null as any)
    expect(lastResources()).toMatchObject({ stepDetail: 'Waiting for the AI to design your site' })
    expect(lastResources().designRuns).toBeUndefined()

    // Three runs, last attempt of the step: a warning and an alert, the store stays live.
    const last = { ...(await siteJob()), created_resources: { computeMode: 'k8s', designRuns: 3, stepErrors: 3 } }
    await advanceProvisioningJob(last as any, null as any)
    expect(alerts.alertProvisioningFailure).toHaveBeenCalledWith('acme', 'site_build', expect.stringContaining('timed out'), 't-1')
    expect(reg.updateProvisioningJob.mock.calls.some(c => c[1].status === 'failed')).toBe(false)
    expect(http.internalRequest).not.toHaveBeenCalled()
  })

  it('the saved design’s own sample products come with it; the starter ones only when it can’t be finished', async () => {
    reg.getDraft.mockResolvedValue({ data: { site: { mode: 'ai', description: 'Handmade candles and soaps' } } })
    studios.studioSiteForTenant.mockResolvedValue(null)
    setup.savedDesign.mockResolvedValue({ id: 's-2', status: 'building', progress: null, pages: {} })
    const res = { computeMode: 'k8s', endpoint: 'ep', seedProfile: 'general' }
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    await advanceProvisioningJob({ ...(await siteJob(true)), step: 'seed_data', created_resources: { ...res } } as any, null as any)
    expect(lastResources()).toMatchObject({ seedWithDesign: true })
    expect(seed.seedTenantData).not.toHaveBeenCalled()

    // Finished: its catalogue is in before the site is sent.
    const catalog = { products: [{ name: 'Soy candle' }], categories: [], brands: [] }
    studios.studioSiteForTenant.mockResolvedValue({ ...session, direction: { id: 'd-1', name: 'Warm Studio' }, catalog })
    seed.seedStudioCatalog.mockResolvedValue({ products: 1, images: 0, categories: 0, brands: 0 })
    await advanceProvisioningJob({ ...(await siteJob()), created_resources: { ...res, seedWithDesign: true } } as any, null as any)
    expect(seed.seedStudioCatalog).toHaveBeenCalledWith('ep', expect.any(String), catalog, 'general', 'INR')
    expect(http.internalRequest).toHaveBeenCalledTimes(1)
    expect(lastResources().seedWithDesign).toBeUndefined()
    expect(seed.seedTenantData).not.toHaveBeenCalled()

    studios.studioSiteForTenant.mockResolvedValue(null)
    setup.savedDesign.mockResolvedValue({ id: 's-2', status: 'failed', progress: null, pages: {} })
    await advanceProvisioningJob({ ...(await siteJob()), created_resources: { ...res, seedWithDesign: true, designRuns: 3 } } as any, null as any)
    expect(seed.seedTenantData).toHaveBeenCalledWith('ep', expect.any(String), 'general', 'INR')
  })

  it('an owner who paid for no design: no default theme and no AI build, the store keeps its standard pages', async () => {
    reg.getDraft.mockResolvedValue({ data: { site: { mode: 'ai', description: 'Handmade candles and soaps' } } })
    studios.studioSiteForTenant.mockResolvedValue(null)
    setup.setupSiteAllowed.mockResolvedValue(null)
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    await advanceProvisioningJob((await siteJob()) as any, null as any)
    expect(themes.applyTheme).not.toHaveBeenCalled()
    expect(http.internalRequest).not.toHaveBeenCalled()
  })

  it('a design paid for or promised is installed though the draft holds no choice', async () => {
    reg.getDraft.mockResolvedValue({ data: { site: { description: 'Handmade candles and soaps' } } })
    studios.studioSiteForTenant.mockResolvedValue(session)
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    for (const owed of [{ design_paid_at: 'x', design_kind: 'theme' }, { free_promised_at: 'x' }]) {
      studios.getStudioSession.mockResolvedValue({ ...session, ...owed })
      await advanceProvisioningJob((await siteJob()) as any, null as any)
    }
    expect(http.internalRequest).toHaveBeenCalledTimes(2)
    expect(themes.applyTheme).not.toHaveBeenCalled()
  })

  it('our standard design, chosen or with no choice on the draft: nothing applied or sent, even with a studio site', async () => {
    studios.studioSiteForTenant.mockResolvedValue(session)
    const { advanceProvisioningJob } = await import('@controller/lib/provisioning/steps')
    for (const site of [{ mode: 'self', description: 'Handmade candles and soaps' }, { description: 'Handmade candles and soaps' }, { skip: false }]) {
      reg.getDraft.mockResolvedValue({ data: { site } })
      await advanceProvisioningJob((await siteJob()) as any, null as any)
    }
    expect(themes.applyTheme).not.toHaveBeenCalled()
    expect(http.internalRequest).not.toHaveBeenCalled()
  })
})

describe('rollback / deprovision never touch a shared node', () => {
  it('rollback deletes the namespace and leaves a launched pool node alone', async () => {
    const provider = new StubProvisioningProvider(0)
    const del = vi.spyOn(provider, 'deleteAppInstance')
    reg.getProvisioningJob.mockResolvedValue(job({ created_resources: { poolInstanceId: 'i-pool' } }))
    const { rollbackProvisioning } = await import('@controller/lib/provisioning/steps')
    await rollbackProvisioning('t-1', provider)
    expect(k8s.remove).toHaveBeenCalledWith('Namespace', 'tenant-acme')
    expect(del).not.toHaveBeenCalled()
  })

  it('refuses to terminate an instance that is not the tenant node (e.g. a stale id pointing at core)', async () => {
    const provider = new StubProvisioningProvider(0)
    const del = vi.spyOn(provider, 'deleteAppInstance')
    reg.getTenant.mockResolvedValue({ ...TENANT, ec2_instance_id: 'i-core' })
    reg.getProvisioningJob.mockResolvedValue(job({ created_resources: { computeMode: 'k8s' } }))
    ec2.describeInstanceName.mockResolvedValue('jeffi-k8s-core')
    const { rollbackProvisioning } = await import('@controller/lib/provisioning/steps')
    await rollbackProvisioning('t-1', provider)
    expect(del).not.toHaveBeenCalled()
    expect(lastResources()).toMatchObject({ manualCleanup: { instance: expect.stringContaining('i-core') } })
  })

  it('terminates the tenant dedicated node', async () => {
    const provider = new StubProvisioningProvider(0)
    const del = vi.spyOn(provider, 'deleteAppInstance')
    reg.getProvisioningJob.mockResolvedValue(job({ created_resources: { computeMode: 'k8s', ec2InstanceId: 'i-t' } }))
    ec2.describeInstanceName.mockResolvedValue('jeffi-k8s-t-acme')
    const { rollbackProvisioning } = await import('@controller/lib/provisioning/steps')
    await rollbackProvisioning('t-1', provider)
    expect(del).toHaveBeenCalledWith('i-t')
  })

  it('deprovision in k8s mode never reclaims the legacy pool and survives a namespace delete error', async () => {
    reg.getTenant.mockResolvedValue({ ...TENANT, rds_endpoint: null })
    reg.getProvisioningJob.mockResolvedValue(job({ status: 'done', created_resources: {} }))
    k8s.remove.mockRejectedValue(new Error('k8s DELETE: 403 forbidden'))
    const { deprovisionTenant } = await import('@controller/lib/provisioning/steps')
    const out = await deprovisionTenant('t-1', new StubProvisioningProvider(0), {})
    expect(out.ok).toBe(true)
    expect(poolAuto.deletePoolIfEmpty).not.toHaveBeenCalled()
    expect(lastResources()).toMatchObject({ manualCleanup: { k8sNamespace: expect.stringContaining('403') } })
  })
})

describe('reconcileK8sPlan', () => {
  const growth = { ...TENANT, plan: 'growth' }

  it('a vCPU quota failure is terminal: recorded, alerted, not parked, store left on its namespace', async () => {
    reg.getTenant.mockResolvedValue(growth)
    reg.getProvisioningJob.mockResolvedValue(job({ status: 'done', created_resources: { computeMode: 'k8s' } }))
    ec2.runInstance.mockRejectedValue(new Error('EC2 RunInstances failed (400): VcpuLimitExceeded'))
    const { reconcileK8sPlan } = await import('@controller/lib/provisioning/steps')
    const r = await reconcileK8sPlan('t-1', new StubProvisioningProvider(0), { force: true })
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining('VcpuLimitExceeded') })
    expect(lastResources()).toMatchObject({ k8sPlanError: expect.stringContaining('VcpuLimitExceeded') })
    expect(lastResources().k8sPendingPlan).toBeUndefined()
    expect(alerts.alertProvisioningFailure).toHaveBeenCalledWith('acme', 'k8s_plan_change', expect.any(String), 't-1')
    expect(k8s.apply).not.toHaveBeenCalled()
  })

  it('a transient failure is parked with a backoff the worker honours', async () => {
    reg.getTenant.mockResolvedValue(growth)
    reg.getProvisioningJob.mockResolvedValue(job({ status: 'done', created_resources: { computeMode: 'k8s' } }))
    ec2.runInstance.mockRejectedValue(new Error('EC2 RunInstances failed (503): ServiceUnavailable'))
    const { reconcileK8sPlan } = await import('@controller/lib/provisioning/steps')
    await reconcileK8sPlan('t-1', new StubProvisioningProvider(0), { force: true })
    const saved = lastResources()
    expect(saved).toMatchObject({ k8sPendingPlan: 'growth', k8sPlanAttempts: 1 })
    expect(saved.k8sPlanNextAt).toBeGreaterThan(Date.now())

    reg.getProvisioningJob.mockResolvedValue(job({ status: 'done', created_resources: saved }))
    ec2.runInstance.mockClear()
    const r = await reconcileK8sPlan('t-1', new StubProvisioningProvider(0))
    expect(r.error).toMatch(/backing off/)
    expect(ec2.runInstance).not.toHaveBeenCalled()
  })

  it('gives up on a node that never joins and terminates only the instance it launched', async () => {
    reg.getTenant.mockResolvedValue(growth)
    k8s.get.mockImplementation(async (kind: string) =>
      kind === 'Node' ? { status: { conditions: [{ type: 'Ready', status: 'False' }] }, spec: {} } : null
    )
    reg.getProvisioningJob.mockResolvedValue(
      job({
        status: 'done',
        created_resources: {
          computeMode: 'k8s',
          k8sPendingPlan: 'growth',
          k8sPendingSince: Date.now() - 21 * 60_000,
          ec2InstanceId: 'i-new',
          k8sPlanLaunchedInstanceId: 'i-new',
        },
      })
    )
    ec2.describeInstanceName.mockResolvedValue('jeffi-k8s-t-acme')
    const provider = new StubProvisioningProvider(0)
    const del = vi.spyOn(provider, 'deleteAppInstance')
    const { reconcileK8sPlan } = await import('@controller/lib/provisioning/steps')
    const r = await reconcileK8sPlan('t-1', provider)
    expect(r.ok).toBe(false)
    expect(del).toHaveBeenCalledWith('i-new')
    expect(lastResources().ec2InstanceId).toBeUndefined()
    expect(lastResources().k8sPendingPlan).toBeUndefined()
  })

  it('never launches a node for a store that is no longer active, and drops its parked change', async () => {
    reg.getTenant.mockResolvedValue({ ...growth, status: 'terminated' })
    reg.getProvisioningJob.mockResolvedValue(
      job({ status: 'done', created_resources: { computeMode: 'k8s', k8sPendingPlan: 'growth' } })
    )
    const { reconcileK8sPlan } = await import('@controller/lib/provisioning/steps')
    const r = await reconcileK8sPlan('t-1', new StubProvisioningProvider(0))
    expect(r.ok).toBe(false)
    expect(ec2.runInstance).not.toHaveBeenCalled()
    expect(lastResources().k8sPendingPlan).toBeUndefined()
  })

  it('a downgrade keeps the dedicated node until the pods have rolled onto the pool', async () => {
    // Downgrade to the shared (pool) tier — the only placement that drains pods off the dedicated node.
    // basic is now dedicated+node, so it no longer rolls onto the pool.
    process.env.COMPUTE_SPEC_ENABLED = 'true'
    const shared = {
      node: { placement: 'pool', type: null, count: 1 },
      db: { mode: 'shared', class: null, storageGb: 10, multiAz: false },
      layout: 'services',
      services: Object.fromEntries(
        ['storefront', 'admin', 'business', 'messaging', 'documents'].map(n => [n, { replicas: 1, maxReplicas: 1, size: 'S' }])
      ),
      storage: { s3Gb: 10 },
    }
    reg.controlPlanePool.mockReturnValue({
      query: vi.fn().mockResolvedValue({ rows: [{ tenant_id: 't-1', desired: shared, applied: shared, node_gen: 0 }] }),
    })
    reg.getTenant.mockResolvedValue({ ...TENANT, plan: 'shared', ec2_instance_id: 'i-ded' })
    reg.getProvisioningJob.mockResolvedValue(
      job({ status: 'done', created_resources: { computeMode: 'k8s', ec2InstanceId: 'i-ded' } })
    )
    deployment = {
      metadata: { generation: 2 },
      spec: { replicas: 1 },
      status: { observedGeneration: 2, replicas: 2, updatedReplicas: 1, readyReplicas: 1 },
    }
    ec2.describeInstanceName.mockResolvedValue('jeffi-k8s-t-acme')
    const provider = new StubProvisioningProvider(0)
    const del = vi.spyOn(provider, 'deleteAppInstance')
    const { reconcileK8sPlan } = await import('@controller/lib/provisioning/steps')
    const pending = await reconcileK8sPlan('t-1', provider, { force: true })
    expect(pending.error).toMatch(/pods to move/)
    expect(del).not.toHaveBeenCalled()
    expect(lastResources()).toMatchObject({ k8sPendingPlan: 'shared' })

    deployment.status = { observedGeneration: 2, replicas: 1, updatedReplicas: 1, readyReplicas: 1 }
    reg.getProvisioningJob.mockResolvedValue(job({ status: 'done', created_resources: lastResources() }))
    const done = await reconcileK8sPlan('t-1', provider)
    expect(done).toMatchObject({ ok: true })
    expect(k8s.remove).toHaveBeenCalledWith('Node', 't-acme')
    expect(del).toHaveBeenCalledWith('i-ded')
    expect(lifecycle.clearTenantEc2Instance).toHaveBeenCalledWith('t-1')
    expect(lastResources().k8sPendingPlan).toBeUndefined()
    delete process.env.COMPUTE_SPEC_ENABLED
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/cron-auth', () => ({ verifyCronRequest: vi.fn(() => true) }))
const reg = vi.hoisted(() => ({ listTenants: vi.fn(), getTenantPlan: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ listTenants: reg.listTenants }))
vi.mock('@/lib/auth/plan-gate', () => ({ getTenantPlan: reg.getTenantPlan }))
const requestMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/internal-http', () => ({ internalRequest: requestMock }))
const compute = vi.hoisted(() => ({ storeLayouts: vi.fn() }))
vi.mock('@controller/lib/compute/store', () => compute)

import { POST } from '@controller/app/api/(internal)/cron/fanout/route'

const BASE = 'http://127.0.0.1:3000'
function post(jobId: string) {
  return new NextRequest('http://localhost/api/cron/fanout', {
    method: 'POST',
    headers: { Authorization: 'Bearer x', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobId }),
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  process.env.CRON_SECRET = 'x'
  process.env.PLATFORM_ROOT_DOMAIN = 'jeffistores.in'
  process.env.CRON_SELF_BASE = BASE
  process.env.CRON_FLAGSHIP_BASE = 'http://flagship-admin:3000'
  process.env.CRON_STORE_BASE = 'http://{slug}-admin:3000'
  requestMock.mockResolvedValue({ ok: true, status: 200 })
  compute.storeLayouts.mockResolvedValue(new Map())
})

const hostsCalled = () => requestMock.mock.calls.map(c => c[1]?.host)
const urlsCalled = () => requestMock.mock.calls.map(c => c[0] as string)

describe('cron fan-out', () => {
  it('rejects an unknown jobId', async () => {
    const res = await POST(post('not_a_job'))
    expect(res.status).toBe(400)
  })

  it('platform-only job runs once against the flagship, no tenant loop', async () => {
    const res = await POST(post('provisioning_worker'))
    const json = await res.json()
    expect(json.mode).toBe('platform')
    expect(reg.listTenants).not.toHaveBeenCalled()
    expect(hostsCalled()).toEqual(['jeffistores.in'])
    expect(urlsCalled()).toEqual([`${BASE}/api/internal/provisioning/worker`])
  })

  it('tenant-scoped job runs flagship + only tenants whose plan grants the scope', async () => {
    // cancel_stale_orders → tenantScope orders:read
    reg.listTenants.mockResolvedValue([
      { id: 't1', slug: 'alpha' },
      { id: 't2', slug: 'bravo' },
    ])
    reg.getTenantPlan.mockImplementation(async (id: string) => ({
      plan: 'x',
      scopes: new Set(id === 't1' ? ['orders:read'] : []), // only alpha is eligible
    }))
    const res = await POST(post('cancel_stale_orders'))
    const json = await res.json()
    expect(json.mode).toBe('tenant')
    expect(json.skippedByPlan).toBe(1)
    expect(hostsCalled().sort()).toEqual(['alpha.jeffistores.in', 'jeffistores.in'])
    // Store jobs run on each store's admin service, not this app.
    expect(urlsCalled().sort()).toEqual(['http://alpha-admin:3000/api/cron/cancel-stale-orders', 'http://flagship-admin:3000/api/cron/cancel-stale-orders'])
  })

  it('isolates a failing tenant — one 500 does not abort the rest', async () => {
    reg.listTenants.mockResolvedValue([{ id: 't1', slug: 'alpha' }])
    reg.getTenantPlan.mockResolvedValue({ plan: 'x', scopes: new Set(['orders:read']) })
    requestMock.mockImplementation(async (url: string, init: any) =>
      (init?.host as string).startsWith('alpha') ? { ok: false, status: 500, body: '{"error":"no such column"}' } : { ok: true, status: 200 }
    )
    const res = await POST(post('cancel_stale_orders'))
    const json = await res.json()
    expect(json.ran).toBe(2) // flagship + alpha both attempted
    expect(json.failed).toBe(1) // only alpha failed
    expect(json.results.find((r: any) => r.slug === 'alpha').detail).toBe('HTTP 500: no such column')
  })

  it('says why a store failed: its error, how long it was waited for, or just the status', async () => {
    reg.listTenants.mockResolvedValue([{ id: 't1', slug: 'alpha' }, { id: 't2', slug: 'bravo' }])
    reg.getTenantPlan.mockResolvedValue({ plan: 'x', scopes: new Set(['orders:read']) })
    requestMock.mockImplementation(async (_url: string, init: any) => {
      if (init.host.startsWith('alpha')) throw new Error('timeout')
      return init.host.startsWith('bravo') ? { ok: false, status: 502, body: '<html>' } : { ok: false, status: 500, body: JSON.stringify({ error: 'x'.repeat(500) }) }
    })
    const { results } = await (await POST(post('cancel_stale_orders'))).json()
    const said = Object.fromEntries(results.map((r: any) => [r.slug, r.detail]))
    expect(said.alpha).toBe('no answer within 280 s')
    expect(said.bravo).toBe('HTTP 502')
    expect(said.flagship).toHaveLength(200)
  })

  it('a list of stores that cannot be read is a failure, not an empty list; the flagship still runs', async () => {
    reg.listTenants.mockRejectedValue(new Error('too many clients'))
    const json = await (await POST(post('cancel_stale_orders'))).json()
    expect(json).toMatchObject({ ran: 1, failed: 1 })
    expect(json.results[0]).toEqual({ host: '', slug: 'stores', status: 'failed', detail: 'the list of stores could not be read: too many clients' })
    expect(hostsCalled()).toEqual(['jeffistores.in'])
  })

  describe('layout', () => {
    const twoStores = () => {
      reg.listTenants.mockResolvedValue([
        { id: 't1', slug: 'alpha' },
        { id: 't2', slug: 'bravo' },
      ])
      reg.getTenantPlan.mockResolvedValue({ plan: 'x', scopes: new Set(['orders:read', 'merchant_sync:read']) })
      compute.storeLayouts.mockResolvedValue(new Map([['t2', 'controller']]))
    }

    it('a store still on the old all-in-one app runs its store crons there ({service}), in one layout lookup', async () => {
      process.env.CRON_STORE_BASE = 'http://{slug}-{service}:3000'
      twoStores()
      await POST(post('cancel_stale_orders'))
      expect(compute.storeLayouts).toHaveBeenCalledTimes(1)
      expect(compute.storeLayouts).toHaveBeenCalledWith(['t1', 't2'])
      expect(urlsCalled().sort()).toEqual([
        'http://alpha-admin-service:3000/api/cron/cancel-stale-orders',
        'http://bravo-controller-service:3000/api/cron/cancel-stale-orders',
        'http://flagship-admin:3000/api/cron/cancel-stale-orders',
      ])
    })

    it('reports a feed sync on the old app as skipped, not failed; stores on their own services get it', async () => {
      process.env.CRON_STORE_BASE = 'http://{slug}-{service}:3000'
      twoStores()
      const json = await (await POST(post('merchant_sync'))).json()
      expect(urlsCalled().sort()).toEqual(['http://alpha-admin-service:3000/api/admin/merchant/sync', 'http://flagship-admin:3000/api/admin/merchant/sync'])
      expect(json.failed).toBe(0)
      expect(json.skipped).toBe(1)
      expect(json.results).toContainEqual({ host: 'bravo.jeffistores.in', slug: 'bravo', status: 'skipped', detail: 'old all-in-one layout' })
    })

    it('without a {service} placeholder the old app is unreachable: skipped', async () => {
      twoStores()
      const json = await (await POST(post('cancel_stale_orders'))).json()
      expect(urlsCalled()).not.toContain('http://bravo-admin:3000/api/cron/cancel-stale-orders')
      expect(json.results.find((r: any) => r.slug === 'bravo')).toMatchObject({ status: 'skipped' })
    })

    it('no store base (local dev router): every store goes through it, no layout lookup', async () => {
      delete process.env.CRON_STORE_BASE
      twoStores()
      await POST(post('cancel_stale_orders'))
      expect(compute.storeLayouts).not.toHaveBeenCalled()
      expect(hostsCalled().sort()).toEqual(['alpha.jeffistores.in', 'bravo.jeffistores.in', 'jeffistores.in'])
    })
  })
})

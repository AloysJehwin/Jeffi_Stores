// @vitest-environment node
import '../../../../../../infra/shared/store-core/tests/helpers/demo-channel'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ tenant: vi.fn(), creds: vi.fn(), record: vi.fn(), process: vi.fn(), india: true, later: [] as (() => Promise<unknown>)[] }))
vi.mock('next/server', async importOriginal => ({ ...(await importOriginal<object>()), after: (job: () => Promise<unknown>) => m.later.push(job) }))
vi.mock('@/lib/tenant-registry', async importOriginal => ({
  ...(await importOriginal<object>()),
  resolveTenantFromHost: m.tenant,
  slugFromHost: (host: string) => ({ slug: host.split('.')[0], isCustomDomain: false }),
}))
vi.mock('@/lib/integrations/resolve', async importOriginal => ({ ...(await importOriginal<object>()), resolveMarketplaceCreds: m.creds }))
vi.mock('@/lib/marketplace/ingest', async importOriginal => ({ ...(await importOriginal<object>()), recordEvents: m.record, processEvents: m.process }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<object>()), getStoreRegion: async () => ({ isIndia: m.india }) }))

import { POST } from '@storefront/app/api/(public)/webhooks/marketplaces/[channel]/route'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'

const store = { tenantId: 't-acme', slug: 'acme', displayName: 'Acme', plan: 'growth', infra: null }
const CREDS = { mode: 'mock', fields: {}, push_token: 'tok-1' }
const ORDER = [{ eventId: 'ev-1', orderId: 'DM-1', status: 'CREATED', lines: [{ lineId: 'L1', sku: 'SKU-1', quantity: 1, price: 100 }] }]
const push = (channel: string, token = 'tok-1', body: unknown = ORDER) =>
  POST(
    new Request(`https://acme.jeffistores.in/api/webhooks/marketplaces/${channel}`, {
      method: 'POST',
      headers: { host: 'acme.jeffistores.in', 'content-type': 'application/json', 'x-push-token': token },
      body: JSON.stringify(body),
    }) as never,
    { params: Promise.resolve({ channel }) }
  )

beforeEach(() => {
  vi.clearAllMocks()
  m.later.length = 0
  m.india = true
  m.tenant.mockResolvedValue(store)
  m.creds.mockResolvedValue(CREDS)
  m.record.mockResolvedValue({ ids: ['e1'], duplicates: 0 })
  m.process.mockImplementation(async () => ({ processed: 1, tenant: getCurrentTenant()?.tenantId }))
})

describe('POST /api/webhooks/marketplaces/[channel]', () => {
  it('stores the push, answers at once and works on it afterwards, in the store', async () => {
    const res = await push('demo')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, received: 1, duplicates: 0, processed: 0 })
    expect(m.record).toHaveBeenCalledWith('demo', [expect.objectContaining({ key: 'ev-1', externalOrderId: 'DM-1' })], 'push')
    expect(m.creds).toHaveBeenCalledWith('demo', 't-acme')
    expect(m.process).not.toHaveBeenCalled()
    expect(m.later).toHaveLength(1)
    expect(await m.later[0]()).toEqual({ processed: 1, tenant: 't-acme' })
    expect(m.process).toHaveBeenCalledWith(['e1'], 30_000)
  })

  it('refuses a wrong push token, and a store without the connection', async () => {
    expect((await push('demo', 'tok-wrong')).status).toBe(401)
    m.creds.mockResolvedValue(null)
    expect((await push('demo')).status).toBe(404)
    expect(m.record).not.toHaveBeenCalled()
  })

  it("is a 404 for a channel with a webhook of its own, an unknown one, or one the store's country lacks", async () => {
    for (const ch of ['flipkart', 'amazon', 'nope']) expect((await push(ch)).status).toBe(404)
    m.india = false
    expect((await push('demo_in')).status).toBe(404)
    expect((await push('demo')).status).toBe(200)
    expect(m.record).toHaveBeenCalledTimes(1)
  })
})

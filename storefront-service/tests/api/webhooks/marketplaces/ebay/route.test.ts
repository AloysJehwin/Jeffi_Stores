// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash } from 'node:crypto'

const m = vi.hoisted(() => ({ verify: vi.fn(), parse: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({
  resolveTenantFromHost: vi.fn(),
  slugFromHost: (host: string) => ({ slug: host.split('.')[0], isCustomDomain: false }),
}))
vi.mock('@/lib/integrations/resolve', () => ({ resolveMarketplaceCreds: vi.fn() }))
vi.mock('@/lib/marketplace/ingest', () => ({ recordEvents: vi.fn(), processEvents: vi.fn() }))
vi.mock('@/lib/marketplace/ebay/kit', () => ({
  ebayKitAdapter: () => ({ verifyNotice: m.verify, parsePush: m.parse }),
  ebayKit: { fields: [{ key: 'client_id', label: 'App ID' }], adapter: () => ({}) },
}))

import { GET, POST } from '@storefront/app/api/(public)/webhooks/marketplaces/ebay/route'
import { resolveTenantFromHost } from '@/lib/tenant-registry'
import { resolveMarketplaceCreds } from '@/lib/integrations/resolve'
import { recordEvents, processEvents } from '@/lib/marketplace/ingest'

const HOST = 'acme.jeffistores.in'
const ADDRESS = `https://${HOST}/api/webhooks/marketplaces/ebay`
const TOKEN = 'tok_0123456789abcdef0123456789abcdef'
const store = { tenantId: 't-acme', slug: 'acme', displayName: 'Acme', plan: 'pro', infra: null }
const get = (qs: string) => new Request(`http://10.0.0.5:3000/api/webhooks/marketplaces/ebay${qs}`, { headers: { host: HOST } })
const post = (body: string, sig: string | null = 'sig') =>
  new Request('http://10.0.0.5:3000/api/webhooks/marketplaces/ebay', { method: 'POST', body, headers: { host: HOST, ...(sig ? { 'x-ebay-signature': sig } : {}) } })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(resolveTenantFromHost).mockResolvedValue(store as any)
  vi.mocked(resolveMarketplaceCreds).mockResolvedValue({ mode: 'live', fields: { verification_token: TOKEN } } as any)
  vi.mocked(recordEvents).mockResolvedValue({ ids: ['e1'], duplicates: 0 })
  vi.mocked(processEvents).mockResolvedValue({ processed: 1, pending: 0 })
})

describe('the eBay address of a store', () => {
  it("answers eBay's challenge with the store's token and the public address", async () => {
    const r = await GET(get('?challenge_code=abc123') as any)
    const want = createHash('sha256').update('abc123').update(TOKEN).update(ADDRESS).digest('hex')
    expect([r.status, await r.json()]).toEqual([200, { challengeResponse: want }])
    expect(vi.mocked(resolveMarketplaceCreds).mock.calls[0][1]).toBe('t-acme')
  })

  it('answers nothing for a store without eBay or without a code', async () => {
    expect((await GET(get('') as any)).status).toBe(404)
    vi.mocked(resolveMarketplaceCreds).mockResolvedValue(null)
    expect((await GET(get('?challenge_code=abc') as any)).status).toBe(404)
  })

  it('refuses a notice whose signature does not check out, and keeps nothing', async () => {
    m.verify.mockResolvedValue(false)
    expect((await POST(post('{"metadata":{}}') as any)).status).toBe(412)
    m.verify.mockRejectedValue(new Error('key fetch failed'))
    expect((await POST(post('{"metadata":{}}') as any)).status).toBe(503)
    expect(recordEvents).not.toHaveBeenCalled()
  })

  it('keeps a signed notice as events and works them through at once', async () => {
    m.verify.mockResolvedValue(true)
    const events = [{ key: 'k', type: 'account_deletion', externalOrderId: null, occurredAt: null, payload: { buyerRef: 'ref' } }]
    m.parse.mockReturnValue(events)
    const body = '{"metadata":{"topic":"MARKETPLACE_ACCOUNT_DELETION"},"notification":{"data":{"username":"buyer"}}}'
    const r = await POST(post(body) as any)
    expect(r.status).toBe(204)
    expect(m.verify).toHaveBeenCalledWith(body, 'sig')
    expect(recordEvents).toHaveBeenCalledWith('ebay', events, 'push')
    expect(processEvents).toHaveBeenCalledWith(['e1'], expect.any(Number))
  })
})

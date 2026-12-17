// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockQueryOne, mockApply, mockRow, mockCreds } = vi.hoisted(() => ({ mockQueryOne: vi.fn(), mockApply: vi.fn(), mockRow: vi.fn(), mockCreds: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({
  resolveTenantFromHost: vi.fn().mockResolvedValue({ tenantId: 't-acme', slug: 'acme' }),
  slugFromHost: () => ({ slug: 'acme', isCustomDomain: false }),
}))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: (_t: unknown, fn: () => unknown) => fn(), billingTenantId: async () => 't-acme' }))
vi.mock('@/lib/shared/db', () => ({ queryOne: mockQueryOne, query: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/reliability/route-inbox', () => ({ inWebhookInbox: (_e: unknown, handle: (f: () => void) => unknown) => handle(() => {}) }))
vi.mock('@/lib/shipping/providers/apply-update', () => ({ applyShipmentUpdate: mockApply }))
vi.mock('@/lib/shipping/providers/registry', () => ({ courierRow: mockRow }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveRegistryCourierCreds: mockCreds }))

import { POST } from '@storefront/app/api/(public)/webhooks/courier/[slug]/route'

const config = {
  operations: { create: { method: 'POST', path: '/o', map: { awb: 'awb' } } },
  statusMap: { DLV: 'delivered', OFD: 'out_for_delivery' },
  webhook: { awb: 'data.awb', status: 'data.code', time: 'data.at', courierName: 'data.partner', tokenHeader: 'X-Swift-Token' },
}
const row = { slug: 'swift', label: 'Swift', builtin: false, enabled: true, priority: 5, baseUrl: 'https://api.swift.test', config, credentials: { api_key: 'PROVIDER_SWIFT_API_KEY', webhook_token: 'PROVIDER_SWIFT_WEBHOOK_TOKEN' } }

const hit = (body: unknown, token: string | null = 'hook-1', slug = 'swift') =>
  POST(
    new Request(`https://acme.jeffistores.in/api/webhooks/courier/${slug}`, {
      method: 'POST',
      headers: { host: 'acme.jeffistores.in', ...(token ? { 'x-swift-token': token } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }) as any,
    { params: Promise.resolve({ slug }) }
  )

beforeEach(() => {
  vi.clearAllMocks()
  mockRow.mockResolvedValue(row)
  mockCreds.mockResolvedValue({ values: { api_key: 'k', webhook_token: 'hook-1' }, isOwn: false })
  mockApply.mockResolvedValue({ orderStatus: 'delivered' })
})

describe('POST /api/webhooks/courier/[slug]', () => {
  it('404s an unknown, coded, switched-off or webhook-less courier and a bad slug', async () => {
    mockRow.mockResolvedValueOnce(null)
    expect((await hit({})).status).toBe(404)
    mockRow.mockResolvedValueOnce({ ...row, builtin: true })
    expect((await hit({})).status).toBe(404)
    mockRow.mockResolvedValueOnce({ ...row, enabled: false })
    expect((await hit({})).status).toBe(404)
    mockRow.mockResolvedValueOnce({ ...row, config: { ...config, webhook: undefined } })
    expect((await hit({})).status).toBe(404)
    expect((await hit({}, 'hook-1', 'Bad Slug')).status).toBe(404)
  })

  it('404s when no token is set and 401s a missing or wrong one', async () => {
    mockCreds.mockResolvedValueOnce({ values: { api_key: 'k' }, isOwn: false })
    expect((await hit({})).status).toBe(404)
    expect((await hit({ data: { awb: 'A1' } }, null)).status).toBe(401)
    expect((await hit({ data: { awb: 'A1' } }, 'nope')).status).toBe(401)
    expect(mockApply).not.toHaveBeenCalled()
  })

  it('rejects bad JSON and accepts a ping with no AWB', async () => {
    expect((await hit('{not json')).status).toBe(400)
    expect(await (await hit({ ping: true })).json()).toEqual({ ok: true, matched: false })
  })

  it('applies a mapped status to the order on this courier', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'o1' })
    const res = await hit({ data: { awb: 'SW1', code: 'DLV', at: '2026-12-17T10:00:00Z', partner: 'Swift Air' } })
    expect(await res.json()).toEqual({ ok: true, matched: true, applied: true, orderStatus: 'delivered' })
    expect(mockQueryOne.mock.calls[0][1]).toEqual(['swift', 'SW1'])
    expect(mockApply).toHaveBeenCalledWith('o1', { shipmentStatus: 'delivered', statusDateTime: '2026-12-17T10:00:00Z', courierEdd: null, courierName: 'Swift Air' })
  })

  it('does not apply an unknown status or an unmatched AWB', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'o1' })
    expect(await (await hit({ data: { awb: 'SW1', code: 'WHAT' } })).json()).toEqual({ ok: true, matched: true, applied: false })
    mockQueryOne.mockResolvedValueOnce(null)
    expect(await (await hit({ data: { awb: 'SW9', code: 'DLV' } })).json()).toEqual({ ok: true, matched: false })
    expect(mockApply).not.toHaveBeenCalled()
  })

  it('asks for a retry when applying fails', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'o1' })
    mockApply.mockRejectedValueOnce(new Error('db down'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await hit({ data: { awb: 'SW1', code: 'OFD' } })).status).toBe(503)
  })
})

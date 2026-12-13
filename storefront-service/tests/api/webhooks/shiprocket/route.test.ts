// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockQueryOne, mockApply } = vi.hoisted(() => ({ mockQueryOne: vi.fn(), mockApply: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({
  resolveTenantFromHost: vi.fn().mockResolvedValue({ tenantId: 't-acme', slug: 'acme' }),
  slugFromHost: () => ({ slug: 'acme', isCustomDomain: false }),
}))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: (_t: unknown, fn: () => unknown) => fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: mockQueryOne, query: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/reliability/route-inbox', () => ({ inWebhookInbox: (_e: unknown, handle: (f: () => void) => unknown) => handle(() => {}) }))
vi.mock('@/lib/shipping/providers/apply-update', () => ({ applyShipmentUpdate: mockApply }))

import { POST } from '@storefront/app/api/(public)/webhooks/shiprocket/route'

const hit = (body: unknown, token: string | null = 'tok-123') =>
  POST(
    new Request('https://acme.jeffistores.in/api/webhooks/shiprocket', {
      method: 'POST',
      headers: { host: 'acme.jeffistores.in', ...(token ? { 'x-api-key': token } : {}) },
      body: JSON.stringify(body),
    }) as any
  )

beforeEach(() => {
  vi.clearAllMocks()
  delete process.env.SHIPROCKET_WEBHOOK_TOKEN
  mockApply.mockResolvedValue({ orderStatus: 'delivered' })
})

describe('POST /api/webhooks/shiprocket', () => {
  it('404s when no token is configured', async () => {
    mockQueryOne.mockResolvedValueOnce(null)
    expect((await hit({ awb: 'A1' })).status).toBe(404)
  })

  it('401s a missing or wrong token', async () => {
    mockQueryOne.mockResolvedValue({ value: 'tok-123' })
    expect((await hit({ awb: 'A1' }, null)).status).toBe(401)
    expect((await hit({ awb: 'A1' }, 'nope')).status).toBe(401)
    expect(mockApply).not.toHaveBeenCalled()
  })

  it('accepts a ping with no shipment', async () => {
    mockQueryOne.mockResolvedValueOnce({ value: 'tok-123' })
    expect((await (await hit({})).json()).matched).toBe(false)
  })

  it('applies a status update to the matching order', async () => {
    mockQueryOne.mockResolvedValueOnce({ value: 'tok-123' }).mockResolvedValueOnce({ id: 'o1' })
    const res = await hit({ awb: 'A1', current_status_id: 7, current_status: 'Delivered', etd: '2026-12-20' })
    expect(res.status).toBe(200)
    expect(mockApply).toHaveBeenCalledWith('o1', expect.objectContaining({ shipmentStatus: 'delivered' }))
  })

  it('ignores an unknown awb', async () => {
    mockQueryOne.mockResolvedValueOnce({ value: 'tok-123' }).mockResolvedValueOnce(null)
    expect((await (await hit({ awb: 'ZZ', current_status_id: 7 })).json()).matched).toBe(false)
    expect(mockApply).not.toHaveBeenCalled()
  })
})

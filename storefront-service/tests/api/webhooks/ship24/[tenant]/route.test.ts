// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockQueryOne, mockRecord, mockAccount, mockLookup } = vi.hoisted(() => ({ mockQueryOne: vi.fn(), mockRecord: vi.fn(), mockAccount: vi.fn(), mockLookup: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ lookupTenantContextBySlug: mockLookup }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ runWithTenantContext: (_t: unknown, fn: () => unknown) => fn(), billingTenantId: async () => 't-berlin' }))
vi.mock('@/lib/shared/db', () => ({ queryOne: mockQueryOne, query: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shipping/manual-tracking', () => ({ recordTrackingUpdate: mockRecord }))
vi.mock('@/lib/shipping/aggregators/ship24-account', () => ({ ship24Account: mockAccount }))

import { POST } from '@storefront/app/api/(public)/webhooks/ship24/[tenant]/route'

const tracking = (events: unknown[], number = '003404343') => ({
  trackings: [{ metadata: { topic: 'tracking/events' }, tracker: { trackingNumber: number, shipmentReference: 'order-1' }, events }],
})
const event = (eventId: string, statusMilestone: string, occurrenceDatetime: string, statusCode: string | null = null) => ({
  eventId, status: `Carrier says ${statusMilestone}`, occurrenceDatetime, location: 'Leipzig', statusCode, statusMilestone,
})

const hit = (body: unknown, auth: string | null = 'Bearer hook-secret', slug = 'berlin') =>
  POST(
    new Request(`https://jeffistores.in/api/webhooks/ship24/${slug}`, {
      method: 'POST',
      headers: auth ? { authorization: auth } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }) as any,
    { params: Promise.resolve({ tenant: slug }) }
  )

beforeEach(() => {
  vi.clearAllMocks()
  mockLookup.mockResolvedValue({ tenantId: 't-berlin', slug: 'berlin' })
  mockAccount.mockResolvedValue({ apiKey: 'k', webhookSecret: 'hook-secret' })
  mockQueryOne.mockResolvedValue({ id: 'order-1' })
  mockRecord.mockResolvedValue({ ok: true, id: 'u1', orderStatus: null })
})

describe('POST /api/webhooks/ship24/[tenant]', () => {
  it('refuses a request without the store secret', async () => {
    expect((await hit(tracking([]), null)).status).toBe(401)
    expect((await hit(tracking([]), 'Bearer wrong')).status).toBe(401)
    mockAccount.mockResolvedValue(null)
    expect((await hit(tracking([]))).status).toBe(401)
    expect(mockRecord).not.toHaveBeenCalled()
  })

  it('answers 404 for an unknown store and 413 for a large body', async () => {
    mockLookup.mockResolvedValueOnce(null)
    expect((await hit(tracking([]))).status).toBe(404)
    expect((await hit('x'.repeat(600 * 1024))).status).toBe(413)
  })

  it('writes the events to the order timeline, oldest first, each by its Ship24 id', async () => {
    const res = await hit(tracking([event('e2', 'delivered', '2025-03-04T17:12:57', 'delivery_delivered'), event('e1', 'in_transit', '2025-03-03T09:00:00', 'transit_handover')]))
    expect(res.status).toBe(200)
    expect(mockQueryOne.mock.calls[0][1]).toEqual(['manual', '003404343', 'order-1'])
    expect(mockRecord.mock.calls.map(c => [c[1].status, c[1].externalId, c[1].source])).toEqual([
      ['picked_up', 'ship24:e1', 'aggregator'],
      ['delivered', 'ship24:e2', 'aggregator'],
    ])
    expect(mockRecord.mock.calls[1][1]).toMatchObject({ happenedAt: '2025-03-04T17:12:57.000Z', location: 'Leipzig', note: 'Carrier says delivered', needsAttention: false })
    expect(await res.json()).toEqual({ ok: true, matched: 1, written: 2 })
  })

  it('takes an update already written once (a retry) as nothing new', async () => {
    mockRecord.mockResolvedValue({ ok: true, id: null, orderStatus: null })
    const res = await hit(tracking([event('e1', 'in_transit', '2025-03-03T09:00:00')]))
    expect(await res.json()).toEqual({ ok: true, matched: 1, written: 0 })
  })

  it('keeps the status on an exception and marks it for staff', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'order-1' }).mockResolvedValueOnce({ status: 'in_transit' }).mockResolvedValueOnce({ status: 'in_transit' })
    await hit(tracking([event('e3', 'in_transit', '2025-03-03T10:00:00', 'customs_exception')]))
    expect(mockRecord.mock.calls[0][1]).toMatchObject({ status: 'in_transit', needsAttention: true, note: 'Carrier says in_transit' })
  })

  it('follows a returning parcel with the rto statuses', async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'order-1' }).mockResolvedValueOnce({ status: 'in_transit' })
    await hit(tracking([event('e5', 'exception', '2025-03-05T09:00:00', 'exception_return'), event('e6', 'exception', '2025-03-06T09:00:00')]))
    expect(mockRecord.mock.calls.map(c => c[1].status)).toEqual(['rto_initiated', 'rto_in_transit'])
  })

  it('answers 200 for a number no order has', async () => {
    mockQueryOne.mockResolvedValue(null)
    const res = await hit(tracking([event('e1', 'in_transit', '2025-03-03T09:00:00')], 'UNKNOWN123'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, matched: 0, written: 0 })
    expect(mockRecord).not.toHaveBeenCalled()
  })

  it('asks Ship24 to retry when writing fails', async () => {
    mockRecord.mockRejectedValue(new Error('db down'))
    expect((await hit(tracking([event('e1', 'in_transit', '2025-03-03T09:00:00')]))).status).toBe(503)
  })
})

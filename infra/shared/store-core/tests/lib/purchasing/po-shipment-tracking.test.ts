import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockFetch, mockRegion, mockAccount, mockCreate } = vi.hoisted(() => ({
  mockFetch: vi.fn(), mockRegion: vi.fn(), mockAccount: vi.fn(), mockCreate: vi.fn(),
}))
vi.mock('@/lib/documents/proxy', () => ({ docServiceFetch: mockFetch }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: mockRegion }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/shipping/aggregators/ship24-account', () => ({ ship24Account: mockAccount }))
vi.mock('@/lib/shipping/aggregators/ship24', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shipping/aggregators/ship24')>()),
  createShip24Tracker: mockCreate,
}))

import { PO_SHIPMENT_STATUSES } from '@jeffi/api-contracts'
import { SHIPMENT_STATUSES } from '@/lib/shipping/shipment-status'
import { applyPoShipmentTracking, runPoShipments } from '@/lib/purchasing/po-shipment-tracking'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
const SID = '11111111-2222-4333-8444-555555555555'
const res = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const calls = () => mockFetch.mock.calls.map(c => [c[0], c[2]?.body])

beforeEach(() => {
  vi.clearAllMocks()
  mockRegion.mockResolvedValue(GERMANY)
  mockAccount.mockResolvedValue({ apiKey: 'k', webhookSecret: 's' })
  mockFetch.mockImplementation(async (path: string) =>
    path.endsWith('/late') ? res({ late: 2 }) : path.endsWith('/trackable') ? res({ shipments: [{ id: SID, tracking_number: '00340 4343', carrier_name: 'DHL' }] }) : res({ ok: true })
  )
})

describe('purchase order shipments job', () => {
  it('keeps the same statuses as orders', () => {
    expect([...PO_SHIPMENT_STATUSES]).toEqual([...SHIPMENT_STATUSES])
  })

  it('sends late notices, then registers a tracker with the store’s own account', async () => {
    mockCreate.mockResolvedValue({ ok: true, value: { trackerId: 'trk1' } })
    expect(await runPoShipments()).toEqual({ late: 2, registered: 1, failed: 0 })
    expect(mockFetch.mock.calls.every(c => Object.keys(c[1]).length === 0)).toBe(true)
    expect(mockCreate).toHaveBeenCalledWith('k', { trackingNumber: '00340 4343', carrier: 'DHL', destinationCountry: 'DE', orderRef: `po:${SID}` })
    expect(calls()).toContainEqual([`/system/po-shipments/${SID}/tracker`, { state: 'registered', id: 'trk1' }])
  })

  it('records a refused tracker with its reason', async () => {
    mockCreate.mockResolvedValue({ ok: false, reason: 'refused', code: 'invalid_number' })
    expect(await runPoShipments()).toMatchObject({ registered: 0, failed: 1 })
    expect(calls()).toContainEqual([`/system/po-shipments/${SID}/tracker`, { state: 'failed', reason: 'invalid_number' }])
  })

  it('a passing failure (Ship24 unavailable) is tried again later, not turned off', async () => {
    mockCreate.mockResolvedValue({ ok: false, reason: 'unavailable', code: null })
    await runPoShipments()
    expect(calls()).toContainEqual([`/system/po-shipments/${SID}/tracker`, { state: 'retry', reason: 'unavailable' }])
  })

  it('registers nothing in an Indian store or without Ship24, and leaves the shipments for later', async () => {
    mockRegion.mockResolvedValue({ ...GERMANY, country: 'IN', isIndia: true })
    expect(await runPoShipments()).toEqual({ late: 2, registered: 0, failed: 0 })
    mockRegion.mockResolvedValue(GERMANY)
    mockAccount.mockResolvedValue(null)
    await runPoShipments()
    expect(mockCreate).not.toHaveBeenCalled()
    expect(calls().map(c => c[0])).toEqual(['/system/po-shipments/late', '/system/po-shipments/late'])
  })

  it('fails the run when document-service does', async () => {
    mockFetch.mockResolvedValueOnce(res({ error: 'x' }, 500))
    await expect(runPoShipments()).rejects.toThrow('late 500')
  })
})

describe('Ship24 updates of a purchase order shipment', () => {
  const tracking = (events: any[]) => ({ trackingNumber: '003404343', orderRef: `po:${SID}`, generatedAt: null, events })
  const ev = (id: string, at: string, statusMilestone: string, statusCode: string | null = null) => ({ eventId: id, text: 'scan', occurredAt: at, location: 'Hub', statusCode, statusMilestone })

  it('sends each event in time order, once per Ship24 event id', async () => {
    mockFetch.mockResolvedValueOnce(res({ written: true, status: 'in_transit' })).mockResolvedValueOnce(res({ written: false, status: 'delivered' }))
    const r = await applyPoShipmentTracking(tracking([ev('e2', '2026-12-29T10:00:00Z', 'delivered'), ev('e1', '2026-12-28T10:00:00Z', 'in_transit')]), new Date('2026-12-30T00:00:00Z'))
    expect(r).toEqual({ matched: true, written: 1 })
    expect(calls().map(c => (c[1] as any).external_id)).toEqual(['ship24:e1', 'ship24:e2'])
    expect(calls()[0]).toEqual([`/system/po-shipments/${SID}/events`, expect.objectContaining({ status: 'in_transit', location: 'Hub', happened_at: '2026-12-28T10:00:00.000Z' })])
  })

  it('does not match a reference that is not a shipment id, or one document-service does not know', async () => {
    expect(await applyPoShipmentTracking({ ...tracking([]), orderRef: 'po:nope' })).toEqual({ matched: false, written: 0 })
    mockFetch.mockResolvedValueOnce(res({ error: 'not_found' }, 404))
    expect(await applyPoShipmentTracking(tracking([ev('e1', '2026-12-28T10:00:00Z', 'in_transit')]))).toEqual({ matched: false, written: 0 })
  })
})

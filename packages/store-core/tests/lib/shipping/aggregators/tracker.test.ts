import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockQuery, mockQueryOne, mockRegion, mockAccount, mockCreate } = vi.hoisted(() => ({
  mockQuery: vi.fn(), mockQueryOne: vi.fn(), mockRegion: vi.fn(), mockAccount: vi.fn(), mockCreate: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ query: mockQuery, queryOne: mockQueryOne, queryMany: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: mockRegion }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't1' }))
vi.mock('@/lib/shipping/providers/manual', () => ({ MANUAL_PROVIDER_ID: 'manual' }))
vi.mock('@/lib/shipping/aggregators/ship24-account', () => ({ ship24Account: mockAccount }))
vi.mock('@/lib/shipping/aggregators/ship24', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/shipping/aggregators/ship24')>()),
  createShip24Tracker: mockCreate,
}))

import { autoTracking, registerShip24Tracker } from '@/lib/shipping/aggregators/tracker'

const GERMANY = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'none', fyStartMonth: 1, isIndia: false }
const order = { id: 'o1', awb_number: '00340 4343', courier_name: 'DHL Paket', shipping_provider: 'manual', shipping_address_snapshot: { country_code: 'at' } }

beforeEach(() => {
  vi.clearAllMocks()
  mockRegion.mockResolvedValue(GERMANY)
  mockAccount.mockResolvedValue({ apiKey: 'k', webhookSecret: 's' })
})

describe('Ship24 tracker on save', () => {
  it('sends nothing in an Indian store', async () => {
    mockRegion.mockResolvedValue({ ...GERMANY, country: 'IN', isIndia: true })
    expect(await registerShip24Tracker('o1')).toBeNull()
    expect(mockQueryOne).not.toHaveBeenCalled()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('sends nothing when Ship24 is not connected', async () => {
    mockQueryOne.mockResolvedValueOnce(order)
    mockAccount.mockResolvedValue(null)
    expect(await registerShip24Tracker('o1')).toBeNull()
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('registers the number with the carrier, the destination country and the order id, and keeps the state', async () => {
    mockQueryOne.mockResolvedValueOnce(order).mockResolvedValueOnce(null)
    mockCreate.mockResolvedValue({ ok: true, value: { trackerId: 'trk' } })
    expect(await registerShip24Tracker('o1')).toEqual({ state: 'on', reason: null })
    expect(mockCreate).toHaveBeenCalledWith('k', { trackingNumber: '00340 4343', carrier: 'DHL Paket', destinationCountry: 'AT', orderRef: 'o1' })
    expect(mockQuery.mock.calls.at(-1)?.[1]).toEqual(['o1', '003404343', 'trk', 'on', null])
  })

  it('keeps a refusal as the reason, and registers again when the number changed', async () => {
    mockQueryOne.mockResolvedValueOnce(order).mockResolvedValueOnce({ tracking_number: 'OLD12345', state: 'on', reason: null })
    mockCreate.mockResolvedValue({ ok: false, reason: 'refused', code: 'validation_error' })
    expect(await registerShip24Tracker('o1')).toEqual({ state: 'refused', reason: 'validation_error' })
    expect(mockCreate).toHaveBeenCalledTimes(1)
  })

  it('does not register the same number twice', async () => {
    mockQueryOne.mockResolvedValueOnce(order).mockResolvedValueOnce({ tracking_number: '003404343', state: 'on', reason: null })
    expect(await registerShip24Tracker('o1')).toEqual({ state: 'on', reason: null })
    expect(mockCreate).not.toHaveBeenCalled()
  })

  it('tells the shipment box why updates are off', async () => {
    mockAccount.mockResolvedValueOnce(null)
    mockQueryOne.mockResolvedValue(null)
    expect(await autoTracking('o1')).toEqual({ state: 'not_connected', reason: null })
    mockQueryOne.mockResolvedValueOnce({ tracking_number: 'OLD12345', state: 'on', reason: null }).mockResolvedValueOnce({ awb_number: '00340 4343' })
    expect(await autoTracking('o1')).toEqual({ state: 'off', reason: null })
  })
})

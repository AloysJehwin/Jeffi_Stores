import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))

import {
  createShip24Tracker,
  readShip24Webhook,
  ship24CourierCode,
  ship24Number,
  ship24SecretMatches,
  ship24Time,
  testShip24Key,
} from '@/lib/shipping/aggregators/ship24'

const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body })

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ship24 client', () => {
  it('creates a tracker with only the number, carrier, country and order reference', async () => {
    fetchMock.mockResolvedValue(reply(201, { data: { tracker: { trackerId: 'trk-1' } } }))
    const r = await createShip24Tracker('key-secret', { trackingNumber: '9400 1159 0104', carrier: 'USPS', destinationCountry: 'US', orderRef: 'order-1' })
    expect(r).toEqual({ ok: true, value: { trackerId: 'trk-1' } })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.ship24.com/public/v1/trackers')
    expect(init.headers.Authorization).toBe('Bearer key-secret')
    expect(init.signal).toBeDefined()
    expect(JSON.parse(init.body)).toEqual({ trackingNumber: '940011590104', shipmentReference: 'order-1', destinationCountryCode: 'US', courierCode: ['us-post'] })
  })

  it('leaves an undocumented carrier to Ship24 and refuses a number Ship24 would refuse, without a call', async () => {
    expect(ship24CourierCode('DHL Paket')).toBeNull()
    expect(ship24CourierCode('La Poste / Colissimo')).toBe('fr-post')
    expect(ship24Number('ab')).toBeNull()
    const r = await createShip24Tracker('k', { trackingNumber: 'a#b', carrier: null, destinationCountry: null, orderRef: 'o' })
    expect(r).toEqual({ ok: false, reason: 'refused', code: 'invalid_number' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('names the failure by Ship24 code and never carries the key', async () => {
    fetchMock.mockResolvedValueOnce(reply(401, { errors: [{ code: 'auth_invalid_api_key', message: 'bad key-secret' }] }))
    const bad = await createShip24Tracker('key-secret', { trackingNumber: 'ABCDE12345', carrier: null, destinationCountry: 'DE', orderRef: 'o' })
    expect(bad).toEqual({ ok: false, reason: 'unauthorized', code: 'auth_invalid_api_key' })
    expect(JSON.stringify(bad)).not.toContain('key-secret')
    fetchMock.mockResolvedValueOnce(reply(400, { errors: [{ code: 'validation_error' }] }))
    expect((await createShip24Tracker('k', { trackingNumber: 'ABCDE12345', carrier: null, destinationCountry: null, orderRef: 'o' })).ok).toBe(false)
    fetchMock.mockRejectedValueOnce(new Error('timeout'))
    expect(await testShip24Key('k')).toEqual({ ok: false, reason: 'unavailable', code: null })
  })

  it('tests a key on the quota call', async () => {
    fetchMock.mockResolvedValue(reply(200, { data: { quotas: [] } }))
    expect(await testShip24Key('k')).toEqual({ ok: true, value: null })
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.ship24.com/public/v1/quotas')
  })

  it('matches the webhook secret only as a Bearer value of the same length', () => {
    expect(ship24SecretMatches('Bearer s3cret', 's3cret')).toBe(true)
    expect(ship24SecretMatches('Bearer s3cre', 's3cret')).toBe(false)
    expect(ship24SecretMatches('s3cret', 's3cret')).toBe(false)
    expect(ship24SecretMatches(null, 's3cret')).toBe(false)
    expect(ship24SecretMatches('Bearer x', '')).toBe(false)
  })

  it('reads tracking results and skips proof-of-delivery messages', () => {
    const list = readShip24Webhook({
      trackings: [
        {
          metadata: { topic: 'tracking/events', generatedAt: '2025-03-04T17:13:35.000Z' },
          tracker: { trackingNumber: 'LD092249817CN', shipmentReference: 'order-1' },
          events: [{ eventId: 'e1', status: 'Delivered', occurrenceDatetime: '2025-03-04T17:12:57', statusCode: 'delivery_delivered', statusMilestone: 'delivered' }],
        },
        { metadata: { topic: 'tracking/pod' }, tracker: { trackingNumber: 'X' } },
        { tracker: {} },
      ],
    })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ trackingNumber: 'LD092249817CN', orderRef: 'order-1', events: [{ eventId: 'e1', statusMilestone: 'delivered' }] })
    expect(readShip24Webhook(null)).toEqual([])
  })

  it('reads a local time without offset as UTC and never in the future', () => {
    const now = new Date('2025-03-04T12:00:00Z')
    expect(ship24Time('2025-03-04T10:12:57', now)?.toISOString()).toBe('2025-03-04T10:12:57.000Z')
    expect(ship24Time('2025-03-04T10:12:57+02:00', now)?.toISOString()).toBe('2025-03-04T08:12:57.000Z')
    expect(ship24Time('2025-03-04T17:12:57', now)?.toISOString()).toBe(now.toISOString())
    expect(ship24Time('2025-03-03', now)?.toISOString()).toBe('2025-03-03T12:00:00.000Z')
    expect(ship24Time('nonsense', now)).toBeNull()
  })
})

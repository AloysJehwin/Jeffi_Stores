import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('https', () => {
  const EventEmitter = require('events')
  return {
    default: {
      get: vi.fn(),
    },
  }
})

// India unless a test sets a store abroad; plain values, so clearAllMocks leaves them alone.
const store = vi.hoisted(() => ({ region: null as null | Record<string, unknown>, zones: [] as unknown[] }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => store.region ?? INDIA_REGION }
})
vi.mock('@/lib/shipping/zones-load', () => ({ loadShippingZones: async () => store.zones }))
const courier = vi.hoisted(() => ({ check: vi.fn(), enabled: vi.fn() }))
vi.mock('@/lib/shipping/serviceability', () => ({ checkoutServiceability: courier.check }))
vi.mock('@/lib/shipping/providers', () => ({ enabledProviders: courier.enabled }))

import https from 'https'
import { GET } from '@storefront/app/api/(public)/delivery-check/route'
import { defaultsForCountry } from '@/lib/region/store-region'
import { zoneFromRow } from '@/lib/shipping/zones'

function makeReq(pincode?: string, country?: string) {
  const url = new URL('http://localhost/api/delivery-check')
  if (pincode !== undefined) url.searchParams.set('pincode', pincode)
  if (country !== undefined) url.searchParams.set('country', country)
  return new NextRequest(url.toString())
}

function mockHttpsGet(responseBody: string) {
  vi.mocked(https.get).mockImplementation((_url: any, _options: any, callback: any) => {
    const { EventEmitter } = require('events')
    const res = new EventEmitter()
    const req = new EventEmitter()
    callback(res)
    setImmediate(() => {
      res.emit('data', responseBody)
      res.emit('end')
    })
    return req as any
  })
}

function mockHttpsGetError(err: Error) {
  vi.mocked(https.get).mockImplementation((_url: any, _options: any, _callback: any) => {
    const { EventEmitter } = require('events')
    const req = new EventEmitter()
    setImmediate(() => req.emit('error', err))
    return req as any
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  courier.check.mockResolvedValue({ serviceable: true })
  courier.enabled.mockResolvedValue([{ id: 'delhivery' }])
})

describe('GET /api/delivery-check', () => {
  it('returns serviceable=false for missing pincode', async () => {
    const res = await GET(makeReq())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.serviceable).toBe(false)
    expect(body.message).toMatch(/valid 6-digit/)
  })

  it('returns serviceable=false for short pincode', async () => {
    const res = await GET(makeReq('1234'))
    const body = await res.json()
    expect(body.serviceable).toBe(false)
  })

  it('returns serviceable=false for non-numeric pincode', async () => {
    const res = await GET(makeReq('abcdef'))
    const body = await res.json()
    expect(body.serviceable).toBe(false)
  })

  it('returns serviceable=false when postal API returns non-Success status', async () => {
    mockHttpsGet(JSON.stringify([{ Status: 'Error', PostOffice: null }]))
    const res = await GET(makeReq('600001'))
    const body = await res.json()
    expect(body.serviceable).toBe(false)
    expect(body.message).toMatch(/not found/)
  })

  it('returns serviceable=false when PostOffice is empty', async () => {
    mockHttpsGet(JSON.stringify([{ Status: 'Success', PostOffice: [] }]))
    const res = await GET(makeReq('600001'))
    const body = await res.json()
    expect(body.serviceable).toBe(false)
  })

  it('returns serviceable=true on valid pincode with post office', async () => {
    mockHttpsGet(
      JSON.stringify([
        {
          Status: 'Success',
          PostOffice: [{ Name: 'Anna Nagar', District: 'Chennai', State: 'Tamil Nadu' }],
        },
      ])
    )
    const res = await GET(makeReq('600040'))
    const body = await res.json()
    expect(body.serviceable).toBe(true)
    expect(body.message).toContain('Anna Nagar')
    expect(body.message).toContain('Chennai')
  })

  it("names the place once, without India Post's stray blanks", async () => {
    mockHttpsGet(JSON.stringify([{ Status: 'Success', PostOffice: [{ Name: 'Bangalore ', District: 'Bangalore', State: 'Karnataka' }] }]))
    expect(await (await GET(makeReq('560001'))).json()).toEqual({ serviceable: true, message: 'Delivery available to Bangalore, Karnataka' })
  })

  it("promises nothing the checkout refuses: the courier's no, no courier at all, a courier that can't be asked", async () => {
    const ask = async (service: unknown, enabled: unknown[] = [{ id: 'delhivery' }]) => {
      mockHttpsGet(JSON.stringify([{ Status: 'Success', PostOffice: [{ Name: 'Tawang', District: 'Tawang', State: 'Arunachal Pradesh' }] }]))
      courier.check.mockResolvedValue(service)
      courier.enabled.mockResolvedValue(enabled)
      return (await GET(makeReq('790104'))).json()
    }
    expect(await ask({ serviceable: false })).toEqual({ serviceable: false, message: expect.stringMatching(/not available to this pincode/) })
    expect(await ask({ serviceable: false, error: 'Delivery partner not configured.', unconfigured: true }, [])).toEqual({ serviceable: false, message: expect.stringMatching(/can't deliver orders yet/) })
    expect(await ask({ serviceable: false, error: 'Could not reach the delivery partner.' })).toEqual({ serviceable: false, message: expect.stringMatching(/Could not check/) })
  })

  it("goes by the courier when India Post can't be asked", async () => {
    mockHttpsGetError(new Error('network fail'))
    expect(await (await GET(makeReq('600001'))).json()).toEqual({ serviceable: true, message: 'Delivery available to 600001' })

    courier.check.mockResolvedValue({ serviceable: false, error: 'Could not reach the delivery partner.' })
    const body = await (await GET(makeReq('600001'))).json()
    expect(body.serviceable).toBe(false)
    expect(body.message).toMatch(/Could not check/)
  })

  it("reads India Post's broken answer as no answer", async () => {
    mockHttpsGet('not-json')
    courier.check.mockRejectedValue(new Error('no courier table'))
    const body = await (await GET(makeReq('600001'))).json()
    expect(body.serviceable).toBe(false)
    expect(body.message).toMatch(/Could not check/)
  })
})

describe('GET /api/delivery-check — shipping zones abroad', () => {
  const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
  afterEach(() => {
    store.region = null
    store.zones = []
  })

  it('answers from the zones abroad without asking India Post, where India wants a 6-digit pincode', async () => {
    expect((await (await GET(makeReq('10117'))).json()).message).toMatch(/valid 6-digit/)

    store.region = GERMANY
    store.zones = [
      zoneFromRow({ id: 'de', name: 'Germany', countries: ['DE'], base_rate: '4.90' }),
      zoneFromRow({ id: 'uk', name: 'London', countries: ['GB'], postcodes: ['SW', 'E1'], base_rate: '9.90' }),
    ]
    expect(await (await GET(makeReq('10117'))).json()).toEqual({ serviceable: true, message: 'We deliver to this address.' })
    let body = await (await GET(makeReq('94105', 'US'))).json()
    expect(body).toEqual({ serviceable: false, message: "We don't deliver to this country. Please use a different delivery address." })
    body = await (await GET(makeReq('M1 1AE', 'GB'))).json()
    expect(body).toEqual({ serviceable: false, message: "We don't deliver to this area. Please use a different delivery address." })
    expect(https.get).not.toHaveBeenCalled()
  })

  it('refuses every address abroad while the store has no zones', async () => {
    expect((await (await GET(makeReq('1234'))).json()).message).toMatch(/pincode/)

    store.region = GERMANY
    const body = await (await GET(makeReq('10117'))).json()
    expect(body.serviceable).toBe(false)
    expect(body.message).not.toMatch(/pincode/i)
  })
})

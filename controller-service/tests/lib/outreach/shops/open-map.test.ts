// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { askMap, mailOf, mobileOf, nearestTown, readShops, shopQuery, sitesOf } from '@controller/lib/outreach/shops/open-map'
import { regionOf } from '@controller/lib/outreach/shops/regions'
import { area, shop, town } from './map-fixture'

const TN = regionOf('IN-TN')!
const US = regionOf('US-OH')!
const AU = regionOf('AU-VIC')!
const read = (elements: ReturnType<typeof shop>[], region = TN, withoutWebsite = false) => readShops([area(), ...elements], region, { withoutWebsite })

afterEach(() => vi.unstubAllGlobals())

describe('shopQuery', () => {
  it('asks for the trades of one state, with the contact its country allows', () => {
    const q = shopQuery(TN, ['clothes', 'books'], 50)
    expect(q).toContain('area["ISO3166-2"="IN-TN"]')
    expect(q).toContain('"shop"~"^(clothes|fashion|boutique|fabric|sewing|wool|books|stationery|comics)$"')
    expect(q).toContain('[~"^(contact:mobile|mobile|phone|contact:phone)$"~"."]')
    expect(q).toContain('out center meta 50;')
    expect(shopQuery(US, ['books'])).toContain('[~"^(email|contact:email)$"~"."]')
  })
})

describe('askMap', () => {
  const reply = (status: number, body: unknown) => {
    const f = vi.fn(async (_url: string, _init: { headers: Record<string, string>; body: URLSearchParams }) => new Response(JSON.stringify(body), { status }))
    vi.stubGlobal('fetch', f)
    return f
  }

  it('returns the entries and says when there were more', async () => {
    const f = reply(200, { elements: [area(), shop({}), shop({}), town('Madhuranagar', 11, 77)] })
    expect(await askMap(TN, ['clothes'], 2)).toMatchObject({ cut: true })
    expect((await askMap(TN, ['clothes'], 3)).cut).toBe(false)
    expect(f.mock.calls[0][0]).toBe('https://overpass-api.de/api/interpreter')
    expect(f.mock.calls[0][1].body.get('data')).toBe(shopQuery(TN, ['clothes'], 2))
  })

  it.each([
    ['a half answer after its time ran out', 200, { elements: [area(), shop({})], remark: 'runtime error: Query timed out in "query" at line 1' }, 'slow'],
    ['a state it does not know', 200, { elements: [] }, 'area'],
    ['too many requests', 429, {}, 'busy'],
    ['an overloaded server', 504, {}, 'slow'],
    ['anything else', 400, {}, 'failed'],
    ['no JSON list', 200, { ok: true }, 'failed'],
  ])('never takes %s for a result', async (_what, status, body, code) => {
    reply(status, body)
    await expect(askMap(TN, ['clothes'])).rejects.toMatchObject({ name: 'ShopMapError', code })
  })

  it('tells a slow server from one that cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(Object.assign(new Error('t'), { name: 'TimeoutError' })).mockRejectedValueOnce(new Error('dns')))
    await expect(askMap(TN, ['clothes'])).rejects.toMatchObject({ code: 'slow' })
    await expect(askMap(TN, ['clothes'])).rejects.toMatchObject({ code: 'unreachable' })
  })
})

describe('contacts of an entry', () => {
  it('takes the first Indian mobile, never a landline or a foreign number', () => {
    expect(mobileOf({ phone: '044 2345 6789; +91 98765 43210' })).toBe('+919876543210')
    expect(mobileOf({ phone: '+91 98765 00000', mobile: '98765 43210' })).toBe('+919876543210')
    for (const landline of ['080 2345 6789', '+91 80-41234567', '+91-824-2441234', '(0866) 2412345', '+91 80 4123 4567'])
      expect(mobileOf({ phone: landline }), landline).toBeNull()
    for (const mobile of ['+91 80123 45678', '8012345678', '+91 98 4012 3456', '+91-7598123456']) expect(mobileOf({ phone: mobile }), mobile).toMatch(/^\+91[6-9]\d{9}$/)
    expect(mobileOf({ phone: '+65 9123 4567' })).toBeNull()
  })

  it('takes a well-formed mail address', () => {
    expect(mailOf({ email: 'Hello@Shop.Example' })).toBe('hello@shop.example')
    expect(mailOf({ email: 'see website', 'contact:email': 'mailto:a@b.example;c@d.example' })).toBe('a@b.example')
    expect(mailOf({ email: 'a@b' })).toBeNull()
  })

  it('tells a site of its own from a page on a network', () => {
    expect(sitesOf({ website: 'www.sarees.example' })).toEqual({ website: 'https://www.sarees.example/', social: null })
    expect(sitesOf({ website: 'https://www.facebook.com/sarees' })).toEqual({ website: null, social: 'https://www.facebook.com/sarees' })
    expect(sitesOf({ 'contact:instagram': '@sarees_shop', website: 'https://sarees.example' })).toEqual({ website: 'https://sarees.example/', social: 'https://www.instagram.com/sarees_shop' })
    expect(sitesOf({ website: 'none' })).toEqual({ website: null, social: null })
  })
})

describe('nearestTown', () => {
  const towns = [{ name: 'Smallville', lat: 11, lon: 77.05, city: false }, { name: 'Bigtown', lat: 11, lon: 77.12, city: true }]
  it('prefers the city a suburb belongs to, and stays silent far away', () => {
    expect(nearestTown({ lat: 11, lon: 77.049 }, towns)).toBe('Smallville')
    expect(nearestTown({ lat: 11, lon: 77.09 }, towns)).toBe('Bigtown')
    expect(nearestTown({ lat: 14, lon: 77 }, towns)).toBeNull()
    expect(nearestTown(null, towns)).toBeNull()
  })
})

describe('readShops', () => {
  it('reads one shop in India: called on its mobile, its mail not taken over', () => {
    const r = read([town('Madhuranagar', 11.01, 77), shop({ name: ' Kaveri  Silks ', phone: '98765 43210', email: 'a@b.example', 'addr:housenumber': '4', 'addr:street': 'Car Street', 'addr:postcode': '600001', opening_hours: ' Mo-Sa  10:00-20:00' }, { id: 7 })])
    expect(r).toEqual({
      found: 1, left: { chain: 0, unfit: 0, website: 0, noWay: 0, repeat: 0 },
      shops: [{
        ref: 'node/7', name: 'Kaveri Silks', trade: 'clothes', city: 'Madhuranagar', address: '4 Car Street, 600001', language: 'ta',
        phone: '+919876543210', email: null, website: null, social: null, hours: 'Mo-Sa 10:00-20:00', way: 'call', listedAt: '2026-05-01T10:00:00Z',
      }],
    })
  })

  it('writes in the United States, and in Australia only after a look at the address', () => {
    const one = shop({ email: 'a@b.example', phone: '+1 216 555 0100' })
    expect(read([one], US).shops[0]).toMatchObject({ way: 'mail', email: 'a@b.example', phone: null, language: 'en' })
    expect(read([one], AU).shops[0]).toMatchObject({ way: 'mail_check', email: 'a@b.example', phone: null })
  })

  it('keeps nothing where the rules are not open', () => {
    const DE = { code: 'DE-BE', name: 'Berlin', language: 'de' }
    expect(read([shop({ email: 'a@b.example', phone: '+49 30 123456' })], DE)).toMatchObject({ found: 1, shops: [], left: { noWay: 1 } })
  })

  it('leaves out brands, chains, landlines, repeats and, when asked, shops with a site', () => {
    const r = read([
      shop({ name: 'Bigbrand', brand: 'Bigbrand', phone: '9876500001' }),
      ...['9876500002', '9876500003', '9876500004'].map(phone => shop({ name: 'Same Name', phone })),
      ...['A', 'B', 'C'].map(name => shop({ name, phone: '9876500005' })),
      shop({ name: 'Landline', phone: '080 2345 6789' }),
      shop({ name: 'With site', phone: '9876500006', website: 'https://site.example' }),
      shop({ name: 'First', phone: '9876500007' }), shop({ name: 'Second', phone: '98765 00007' }),
      shop({ name: 'Salon', shop: 'hairdresser', phone: '9876500008' }),
    ], TN, true)
    expect(r.shops.map(s => s.name)).toEqual(['First'])
    expect(r).toMatchObject({ found: 11, left: { chain: 7, website: 1, noWay: 1, repeat: 1 } })
  })

  const kept = (...tags: Record<string, string>[]) => read(tags.map((t, i) => shop({ phone: `98765001${10 + i}`, ...t }))).shops.map(s => s.name)

  it('knows a brand by its name where the map forgot the tag, within its trade', () => {
    expect(kept({ name: 'Bigbrand', brand: 'Bigbrand' }, { name: 'The Bigbrand Shop' }, { name: 'BIGBRAND, Main Road' }, { name: 'Bigbrands Tailoring' }, { name: 'Bigbrand Sofas', shop: 'furniture' }))
      .toEqual(['Bigbrands Tailoring', 'Bigbrand Sofas'])
  })

  it('never takes names that differ in their vowel signs for a chain', () => {
    expect(kept({ name: 'ராஜா' }, { name: 'ரோஜா' }, { name: 'ராஜி' })).toHaveLength(3)
  })

  it('leaves out services and food that cannot be sent, by the name', () => {
    const names = ['Quick Mobile Repair', 'City Laptop Service Centre', 'Corner Tea Stall', 'Party Hire', 'Bridal Salon', 'Fresh Chicken', 'Veg & Fruits']
    const r = read(names.map((name, i) => shop({ name, phone: `98765002${10 + i}` })))
    expect(r).toMatchObject({ shops: [], left: { unfit: names.length } })
    expect(kept({ name: 'Highland Tea Merchants' }, { name: 'Repairman Toys' })).toHaveLength(2)
  })

  it('goes by the script on the sign before the language of the state', () => {
    const language = (name: string, code: string) => read([shop({ name, phone: '9876543210' })], regionOf(code)!).shops[0].language
    expect(language('காவேரி சில்க்ஸ்', 'IN-KA')).toBe('ta')
    expect(language('Kaveri Silks', 'IN-KA')).toBe('kn')
    expect(language('कावेरी', 'IN-MH')).toBe('mr')
    expect(language('कावेरी', 'IN-UP')).toBe('hi')
    expect(language('Kaveri', 'IN-NL')).toBe('en')
  })

  it('takes the town from the address when it names one', () => {
    const city = (v: string) => read([town('Nearby', 11, 77), shop({ phone: '9876543210', 'addr:city': v })]).shops[0].city
    expect(city('Salem, Tamil Nadu')).toBe('Salem')
    expect(city('636001')).toBe('Nearby')
  })
})

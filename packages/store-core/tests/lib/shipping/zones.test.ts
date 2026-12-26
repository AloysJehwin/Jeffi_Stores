import { describe, it, expect } from 'vitest'
import {
  ANY_COUNTRY,
  chargesForDelivery,
  crossesCustoms,
  isPostcodePattern,
  postcodeInPattern,
  zoneCharge,
  zoneFor,
  zoneFromRow,
  zoneInputSchema,
  zonesInputSchema,
  type ShippingZone,
} from '@/lib/shipping/zones'

const zone = (over: Partial<ShippingZone>): ShippingZone => ({
  id: over.id ?? 'z',
  name: over.name ?? 'Zone',
  countries: [],
  postcodes: [],
  sortOrder: 0,
  baseRate: 0,
  weightBands: [],
  freeThreshold: null,
  transitDaysMin: null,
  transitDaysMax: null,
  isActive: true,
  ...over,
})

// A German store: home, the rest of the EU, the UK, and everywhere else.
const germany = [
  zone({ id: 'de', name: 'Germany', countries: ['DE'], sortOrder: 0, baseRate: 4.9, freeThreshold: 50 }),
  zone({ id: 'eu', name: 'EU', countries: ['FR', 'AT', 'NL'], sortOrder: 1, weightBands: [{ upToKg: 2, price: 9.9 }, { upToKg: 10, price: 19.9 }] }),
  zone({ id: 'uk', name: 'UK', countries: ['GB'], sortOrder: 2, baseRate: 14.9 }),
  zone({ id: 'row', name: 'World', countries: [ANY_COUNTRY], sortOrder: 9, baseRate: 29.9 }),
]

describe('postcodeInPattern', () => {
  it('takes prefixes, ignoring case, spaces and hyphens', () => {
    expect(postcodeInPattern('SW1A 1AA', 'sw1a')).toBe(true)
    expect(postcodeInPattern('BT1 5GS', 'BT*')).toBe(true)
    expect(postcodeInPattern('E1 6AN', 'BT*')).toBe(false)
    expect(postcodeInPattern('1000-001', '1000')).toBe(true)
  })

  it('takes numbers between the ends of a range, read at the range length', () => {
    expect(postcodeInPattern('10115', '10000...14999')).toBe(true)
    expect(postcodeInPattern('15000', '10000...14999')).toBe(false)
    expect(postcodeInPattern('94105-1804', '94000...94999')).toBe(true)
    expect(postcodeInPattern('ABC12', '10000...14999')).toBe(false)
  })

  it('takes nothing for an empty postcode', () => {
    expect(postcodeInPattern('', '1')).toBe(false)
  })

  it('reads a range of unequal ends as no pattern', () => {
    expect(isPostcodePattern('100...1999')).toBe(false)
    expect(isPostcodePattern('2000...1000')).toBe(false)
    expect(isPostcodePattern('10000...14999')).toBe(true)
    expect(isPostcodePattern('BT*')).toBe(true)
  })
})

describe('zoneFor', () => {
  it('picks the first zone by sort order that lists the country', () => {
    expect(zoneFor(germany, 'DE', '10115').zone?.id).toBe('de')
    expect(zoneFor(germany, 'fr', '75001').zone?.id).toBe('eu')
    expect(zoneFor(germany, 'GB', 'SW1A 1AA').zone?.id).toBe('uk')
  })

  it('sends other countries to the every-country zone, after the listed ones', () => {
    expect(zoneFor(germany, 'US', '94105').zone?.id).toBe('row')
    const listedLater = [zone({ id: 'row', countries: [ANY_COUNTRY], sortOrder: 0 }), zone({ id: 'us', countries: ['US'], sortOrder: 1 })]
    expect(zoneFor(listedLater, 'US', '94105').zone?.id).toBe('row')
  })

  it('refuses a country no zone lists, as a country miss', () => {
    const noWorld = germany.filter(z => z.id !== 'row')
    expect(zoneFor(noWorld, 'US', '94105')).toEqual({ zone: null, miss: 'country' })
    expect(zoneFor([], 'DE', '10115')).toEqual({ zone: null, miss: 'country' })
  })

  it('refuses a listed country whose postcode no zone takes, as an area miss', () => {
    const berlinOnly = [zone({ id: 'berlin', countries: ['DE'], postcodes: ['10000...14999'] })]
    expect(zoneFor(berlinOnly, 'DE', '10115').zone?.id).toBe('berlin')
    expect(zoneFor(berlinOnly, 'DE', '80331')).toEqual({ zone: null, miss: 'area' })
  })

  it('skips inactive zones', () => {
    const off = [zone({ id: 'de', countries: ['DE'], isActive: false }), zone({ id: 'row', countries: [ANY_COUNTRY], sortOrder: 5 })]
    expect(zoneFor(off, 'DE', '10115').zone?.id).toBe('row')
  })
})

describe('zoneCharge', () => {
  it('charges a flat price, in the store currency', () => {
    expect(zoneCharge(germany[0], { weightGrams: 800, subtotal: 20, currency: 'EUR' })).toEqual({ charge: 4.9, free: false })
  })

  it('is free from the threshold on', () => {
    expect(zoneCharge(germany[0], { weightGrams: 800, subtotal: 50, currency: 'EUR' })).toEqual({ charge: 0, free: true })
  })

  it('prices by the first weight band that takes the parcel', () => {
    expect(zoneCharge(germany[1], { weightGrams: 1500, subtotal: 0, currency: 'EUR' })?.charge).toBe(9.9)
    expect(zoneCharge(germany[1], { weightGrams: 2000, subtotal: 0, currency: 'EUR' })?.charge).toBe(9.9)
    expect(zoneCharge(germany[1], { weightGrams: 2001, subtotal: 0, currency: 'EUR' })?.charge).toBe(19.9)
  })

  it('cannot take a parcel heavier than the last band, threshold or not', () => {
    const banded = zone({ weightBands: [{ upToKg: 2, price: 5 }], freeThreshold: 10 })
    expect(zoneCharge(banded, { weightGrams: 2500, subtotal: 0, currency: 'EUR' })).toBeNull()
    expect(zoneCharge(banded, { weightGrams: 2500, subtotal: 100, currency: 'EUR' })).toBeNull()
  })

  it('rounds at the currency minor unit: whole yen', () => {
    expect(zoneCharge(zone({ baseRate: 1200.4 }), { weightGrams: 100, subtotal: 0, currency: 'JPY' })?.charge).toBe(1200)
  })

  it('keeps a zero price as free shipping, not as no price', () => {
    expect(zoneCharge(zone({ baseRate: 0 }), { weightGrams: 100, subtotal: 0, currency: 'EUR' })).toEqual({ charge: 0, free: false })
  })
})

describe('chargesForDelivery', () => {
  it('is true as soon as one delivery on offer costs something, free above a subtotal or not', () => {
    expect(chargesForDelivery(germany)).toBe(true)
    expect(chargesForDelivery([zone({}), zone({ baseRate: 4.9, freeThreshold: 50 })])).toBe(true)
    expect(chargesForDelivery([zone({ weightBands: [{ upToKg: 2, price: 0 }, { upToKg: 10, price: 9.9 }] })])).toBe(true)
  })

  it('is false when every delivery is free; a switched-off zone and a flat price its weight bands replace don\'t count', () => {
    expect(chargesForDelivery([])).toBe(false)
    expect(chargesForDelivery([zone({}), zone({ baseRate: 9.9, isActive: false })])).toBe(false)
    expect(chargesForDelivery([zone({ baseRate: 9.9, weightBands: [{ upToKg: 2, price: 0 }] })])).toBe(false)
  })
})

describe('zoneFromRow', () => {
  it('reads numeric text, sorts bands and upper-cases countries', () => {
    const z = zoneFromRow({
      id: 'z1',
      name: 'EU',
      countries: ['fr', ' at '],
      postcodes: null,
      sort_order: '2',
      base_rate: '9.90',
      weight_bands: [{ upToKg: 10, price: 19.9 }, { upToKg: 2, price: '9.9' }, { upToKg: 0, price: 1 }],
      free_shipping_threshold: null,
      transit_days_min: 2,
      transit_days_max: '5',
      is_active: true,
    })
    expect(z).toMatchObject({ countries: ['FR', 'AT'], postcodes: [], sortOrder: 2, baseRate: 9.9, freeThreshold: null, transitDaysMin: 2, transitDaysMax: 5 })
    expect(z.weightBands).toEqual([{ upToKg: 2, price: 9.9 }, { upToKg: 10, price: 19.9 }])
  })
})

describe('zoneInputSchema', () => {
  const ok = { name: 'EU', countries: ['fr', 'AT', 'FR'], baseRate: 9.9 }

  it('accepts a zone and drops repeated countries', () => {
    const r = zoneInputSchema.safeParse(ok)
    expect(r.success && r.data.countries).toEqual(['FR', 'AT'])
  })

  it('accepts the every-country marker', () => {
    expect(zoneInputSchema.safeParse({ ...ok, countries: [ANY_COUNTRY] }).success).toBe(true)
  })

  it('refuses unknown countries, no countries and a bad range', () => {
    expect(zoneInputSchema.safeParse({ ...ok, countries: ['XX'] }).success).toBe(false)
    expect(zoneInputSchema.safeParse({ ...ok, countries: [] }).success).toBe(false)
    expect(zoneInputSchema.safeParse({ ...ok, postcodes: ['2000...1000'] }).success).toBe(false)
  })

  it('refuses transit days out of order and repeated band weights', () => {
    expect(zoneInputSchema.safeParse({ ...ok, transitDaysMin: 5, transitDaysMax: 2 }).success).toBe(false)
    expect(zoneInputSchema.safeParse({ ...ok, weightBands: [{ upToKg: 2, price: 1 }, { upToKg: 2, price: 3 }] }).success).toBe(false)
  })

  it('caps the list', () => {
    expect(zonesInputSchema.safeParse({ zones: Array.from({ length: 101 }, () => ok) }).success).toBe(false)
  })

  it('takes only a typed price: an empty one is refused, never saved as free', () => {
    const message = (input: unknown) => {
      const r = zoneInputSchema.safeParse(input)
      return r.success ? null : r.error.issues[0].message
    }
    expect(message({ ...ok, baseRate: null })).toBe('invalidPrice')
    expect(message({ name: 'EU', countries: ['FR'] })).toBe('invalidPrice')
    expect(message({ ...ok, baseRate: null, weightBands: [] })).toBe('invalidPrice')
    expect(message({ ...ok, baseRate: null, weightBands: [{ upToKg: null, price: 4 }] })).toBe('invalidWeight')
    expect(message({ ...ok, baseRate: null, weightBands: [{ upToKg: 1, price: 4 }, { upToKg: 5, price: null }] })).toBe('invalidPrice')
    const free = zoneInputSchema.safeParse({ ...ok, baseRate: 0 })
    expect(free.success && free.data.baseRate).toBe(0)
    // A zone priced by weight needs no flat price.
    expect(zoneInputSchema.safeParse({ ...ok, baseRate: null, weightBands: [{ upToKg: 1, price: 0 }] }).success).toBe(true)
  })
})

describe('isPostcodePattern', () => {
  it('refuses entries no postcode could match and keeps real ones', () => {
    for (const p of ['10115-10117', '10115 - 10117', '1234-5678', '10000–14999', '10000..14999', '10000...1499*', 'BT**', '*', '-', 'SW1A/1AA'])
      expect(isPostcodePattern(p), p).toBe(false)
    for (const p of ['100-0001', '1000-001', '00-001', '12345-6789', '123-456', 'SW1A 1AA', 'BT*', '75', '10000...14999', '10000…14999'])
      expect(isPostcodePattern(p), p).toBe(true)
  })

  it('saves an ellipsis as a range and matches by it', () => {
    const r = zoneInputSchema.safeParse({ name: 'Berlin', countries: ['DE'], baseRate: 4.9, postcodes: [' 10000…14999 '] })
    expect(r.success && r.data.postcodes).toEqual(['10000...14999'])
    expect(postcodeInPattern('10115', '10000…14999')).toBe(true)
  })
})

describe('crossesCustoms', () => {
  it('is false at home and inside the EU, true across a customs border', () => {
    expect(crossesCustoms('DE', 'DE')).toBe(false)
    expect(crossesCustoms('DE', 'FR')).toBe(false)
    expect(crossesCustoms('DE', 'GB')).toBe(true)
    expect(crossesCustoms('GB', 'DE')).toBe(true)
    expect(crossesCustoms('IN', 'IN')).toBe(false)
  })
})

// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { businessWith } from '@controller/lib/outreach/build/brief'
import { pickTheme } from '@controller/lib/outreach/build/sketch'
import { categoryName, deriveProfession, kindLabel, kindPalette, kindText, offerings, parseHighlight, photoQueries, sketchCopy, statLine, stylesFor } from '@controller/lib/outreach/build/sketch-copy'

// The sketch's words from the brief: no cut sentences, no repetition, nothing invented.

const CARS = {
  whatTheyDo: 'we resell cars across all ranges: budget, mid-range and premium',
  audience: 'anyone looking for a second-hand car',
  highlights: ['Over 50 years of experience', 'Multiple awards for customer loyalty', 'Multiple tests done on every car before purchase'],
  hours: 'Every day, 9 am to 9 pm',
  address: 'Whitefield, Bangalore',
  style: 'Warm and traditional',
}

describe('the sketch copy', () => {
  it('turns what they do into a noun phrase, never a cut sentence', () => {
    expect(deriveProfession(CARS.whatTheyDo)).toBe('Car reseller')
    expect(deriveProfession('Resell cars across all ranges: budget, mid-range and premium')).toBe('Car reseller')
    expect(deriveProfession('We are a family-run bakery in Indiranagar offering cakes and cookies')).toBe('Family-run bakery')
    expect(deriveProfession('Second-hand car dealer in Whitefield')).toBe('Second-hand car dealer')
    expect(deriveProfession('we make cakes for weddings')).toBe('Cake maker')
    expect(deriveProfession('Repair shop for bikes')).toBe('Repair shop')
    expect(deriveProfession('we do everything for everyone under the sun and then some more')).toBe('')
    expect(categoryName('car_dealer')).toBe('Car dealer')
    expect(categoryName('establishment')).toBe('')
  })

  it('lists the offerings the owner named, and nothing else', () => {
    expect(offerings(CARS.whatTheyDo)).toEqual(['Budget cars', 'Mid-range cars', 'Premium cars'])
    expect(offerings('We resell cars across all ranges: budget, mid-range and premium cars.')).toEqual(['Budget cars', 'Mid-range cars', 'Premium cars'])
    expect(offerings('We sell cakes, pastries and cookies in Indiranagar.')).toEqual(['Cakes', 'Pastries', 'Cookies'])
    expect(offerings('We sell sofas and beds')).toEqual(['Sofas', 'Beds'])
    expect(offerings('Wedding photography in Chennai')).toEqual([])
    expect(offerings('We sell good quality cars')).toEqual([])
  })

  it('makes numbers stats and the rest short lines', () => {
    expect(parseHighlight('Over 50 years of experience').stat).toEqual({ value: '50+', label: 'Years of experience' })
    expect(parseHighlight('500+ happy customers').stat).toEqual({ value: '500+', label: 'Happy customers' })
    expect(parseHighlight('Served 5000 customers').stat).toEqual({ value: '5000', label: 'Customers served' })
    expect(parseHighlight('Nearly 40 branches').stat).toEqual({ value: '~40', label: 'Branches' })
    expect(parseHighlight('Since 1974').stat).toEqual({ value: '1974', label: 'Established' })
    expect(parseHighlight('Open 9 am to 9 pm').stat).toBeUndefined()
    expect(parseHighlight('Open 24/7').stat).toBeUndefined()
    expect(parseHighlight('Multiple awards for customer loyalty')).toMatchObject({ title: 'Multiple awards for customer loyalty' })
    expect(statLine({ value: '50+', label: 'Years of experience' })).toBe('50+ years of experience')
  })

  it('fills the car dealer: short profession, audience tagline, the description once, services and numbers', () => {
    const c = sketchCopy(CARS, { category: null, city: 'Bangalore' })
    expect(c).toEqual({
      profession: 'Car reseller',
      tagline: 'For anyone looking for a second-hand car',
      about: 'We resell cars across all ranges: budget, mid-range and premium.',
      services: ['Budget cars', 'Mid-range cars', 'Premium cars', 'Multiple awards for customer loyalty', 'Multiple tests done on every car before purchase'],
      stats: [{ value: '50+', label: 'Years of experience' }],
    })
    expect(sketchCopy(CARS, { category: 'Used car dealer' }).profession).toBe('Used car dealer')
  })

  it('keeps one sentence once: a short one is the tagline, the rest of the text is the about', () => {
    const one = sketchCopy({ whatTheyDo: 'Wedding photography in Chennai.' })
    expect(one).toMatchObject({ profession: 'Wedding photography', tagline: 'Wedding photography in Chennai', about: '' })
    const two = sketchCopy({ whatTheyDo: 'Wedding and pre-wedding photography across Tamil Nadu. We also do events.' })
    expect(two).toMatchObject({ tagline: 'Wedding and pre-wedding photography across Tamil Nadu', about: 'We also do events.' })
    expect(sketchCopy({ whatTheyDo: 'Bakery' }, { city: 'Pune' })).toMatchObject({ profession: 'Bakery', tagline: 'Serving Pune', about: '' })
  })

  it('reads no English patterns for another language', () => {
    const c = sketchCopy({ whatTheyDo: 'हम पुरानी कारें बेचते हैं', audience: 'सभी', highlights: ['50 साल का अनुभव'] }, { english: false })
    expect(c.profession).toBe('')
    expect(c.services).toEqual([])
    expect(c.stats).toEqual([{ value: '50', label: 'साल का अनुभव' }])
  })
})

describe('businessWith', () => {
  it('writes the sketch copy, with the category as the profession', () => {
    const b = businessWith({ name: 'Test Business', city: 'Bangalore' }, CARS, 'Used car dealer')
    expect(b).toMatchObject({ profession: 'Used car dealer', tagline: 'For anyone looking for a second-hand car', about: 'We resell cars across all ranges: budget, mid-range and premium.', hours: 'Every day, 9 am to 9 pm' })
    expect(b.tagline).not.toMatch(/…/)
  })

  it('only fills an empty profession when the category is not given, and replaces it when it is', () => {
    expect(businessWith({ name: 'X', profession: 'Prestige Motors' }, CARS).profession).toBe('Prestige Motors')
    expect(businessWith({ name: 'X' }, CARS).profession).toBe('Car reseller')
    expect(businessWith({ name: 'X', profession: 'Car reseller' }, { ...CARS, whatTheyDo: 'we sell bikes' }, null).profession).toBe('Bike seller')
  })
})

// The live case: a template's "Sweet shop" left on a lead that sells refurbished phones.
const PHONES = { whatTheyDo: 'we basically sell refurbished phones, mainly iPhones', audience: 'general public' }

describe('what they said beats the category', () => {
  it('reads the profession from how people say it', () => {
    expect(deriveProfession(PHONES.whatTheyDo)).toBe('Refurbished phone seller')
    expect(deriveProfession('Sells refurbished phones that come with a guarantee')).toBe('Refurbished phone seller')
  })

  it('gives the profession, photos, palette and styles of what they said', () => {
    expect(sketchCopy(PHONES, { category: 'Sweet shop' }).profession).toBe('Refurbished phone seller')
    expect(photoQueries('Sweet shop', PHONES.whatTheyDo)?.[0][0]).toBe('electronics store')
    expect(kindPalette(kindText('Sweet shop', PHONES.whatTheyDo))).toBe('mono-ink')
    expect(stylesFor(kindText('Sweet shop', PHONES.whatTheyDo))).toEqual(stylesFor('Electronics'))
    expect(sketchCopy({ whatTheyDo: 'Fresh sweets and savouries' }, { category: 'Sweet shop' }).profession).toBe('Sweet shop')
  })

  it('replaces a profession that names another kind of business, even with no category given', () => {
    expect(businessWith({ name: 'Apple Store', profession: 'Sweet shop' }, PHONES).profession).toBe('Refurbished phone seller')
    expect(businessWith({ name: 'Apple Store', profession: 'Sweet shop' }, { whatTheyDo: 'We mostly deal with iPhones, checked properly before sale' }).profession).toBeFalsy()
  })

  it('takes an inferred tagline over the audience line', () => {
    expect(businessWith({ name: 'Apple Store' }, PHONES, null, { tagline: 'Pre-owned iPhones, checked and ready' }).tagline).toBe('Pre-owned iPhones, checked and ready')
  })
})

describe('the kind of business', () => {
  it('has photo searches and a palette, and none for what it does not know', () => {
    expect(photoQueries(null, CARS.whatTheyDo)).toEqual([['used car showroom', 'car dealership'], ['car interior'], ['car dealership'], ['cars parked']])
    expect(photoQueries('Dental clinic', undefined)?.[0][0]).toBe('medical clinic reception')
    // As shops here call themselves.
    expect(['Kumar Medicals', 'Electricals shop', 'Gents saloon', 'Blouse stitching'].map(kindLabel)).toEqual(['Healthcare', 'Home services', 'Beauty and salon', 'Fashion and clothing'])
    expect(photoQueries('Workshop', undefined)?.[0]).toEqual(['workshop shop', 'workshop'])
    expect(photoQueries(null, undefined)).toBeNull()
    expect(kindPalette('Used car dealer')).toBe('ocean')
    expect(kindPalette('zzz')).toBeNull()
  })

  it('picks a palette for the kind only when no look is described', () => {
    expect(pickTheme(null, 'c1', null, 'Used car dealer')).toBe('glass.lagoon')
    expect(pickTheme(null, 'c1', 'minimalist.sage', 'Bakery')).toBe('minimalist.sand')
    expect(pickTheme('Warm and traditional', 'c1', null, 'Used car dealer')).toBe('glass.sunset')
    expect(pickTheme('green', 'c1', null, 'Used car dealer')).toBe('glass.mint')
    expect(pickTheme('simple and clean, green', 'c1', null, 'Used car dealer')).toBe('minimalist.sage')
    expect(pickTheme(null, 'c1', 'minimalist.blush', 'something unknown')).toBe('minimalist.blush')
  })
})

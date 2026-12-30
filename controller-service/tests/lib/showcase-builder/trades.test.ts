// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { GENERAL_KINDS, kindOfBusiness, lookFit, showcaseDesigns, TRADE_KINDS, type TradeKind } from '@/lib/site/themes/showcase'
import { PLACES_SUGGESTIONS, placeCategory } from '@controller/lib/outreach/places/model'

// Every kind of business that can reach the generator gets a design that fits it: the Google place types (as the
// call's lead list turns them into a category), our trade list and free words. A kind without a fitting design fails.

const fitting = (kind: TradeKind) => showcaseDesigns().filter(d => lookFit(kind, d.look) > 0 && (!d.kinds?.length || d.kinds.includes(kind.id)))
const category = (type: string) => placeCategory({ primaryType: type, types: [type] }, '')
// Every miss at once, as "<input>: <got> (want <id>)".
const misses = (cases: [string, string, string][]) => cases.filter(([, got, want]) => got !== want).map(([what, got, want]) => `${what}: ${got} (want ${want})`)

// Google types not in any kind's own list, and the kind each should land on.
const MORE_TYPES: Record<string, string> = {
  chocolate_shop: 'sweets', donut_shop: 'bakery', sandwich_shop: 'restaurant', breakfast_restaurant: 'restaurant', seafood_restaurant: 'restaurant',
  steak_house: 'restaurant', asian_grocery_store: 'grocery', food_store: 'grocery', jewelry_store: 'jeweller', home_goods_store: 'furniture',
  department_store: 'general-shop', discount_store: 'general-shop', wholesaler: 'general-shop', sporting_goods_store: 'general-shop',
  electronics_store: 'mobile', beautician: 'salon', physiotherapist: 'clinic', dental_clinic: 'dental', fitness_center: 'gym',
  preschool: 'playschool', university: 'tuition', painter: 'homeservice', plumber: 'homeservice', wedding_venue: 'events', banquet_hall: 'events',
  photographer: 'photo', travel_agency: 'travel', insurance_agency: 'professional', lawyer: 'professional', guest_house: 'stay', hostel: 'stay',
}

const OUR_LIST: Record<(typeof PLACES_SUGGESTIONS)[number], string> = {
  'hardware store': 'hardware', boutique: 'boutique', tailor: 'tailor', 'beauty parlour': 'salon', salon: 'salon', 'sweet shop': 'sweets',
  bakery: 'bakery', 'mobile repair shop': 'mobile', 'electrical shop': 'hardware', 'furniture shop': 'furniture', 'stationery shop': 'printing',
  'gift shop': 'printing', optician: 'optician', 'jewellery shop': 'jeweller', 'saree shop': 'boutique', 'grocery store': 'grocery',
  restaurant: 'restaurant', caterer: 'caterer', 'photo studio': 'photo', 'printing press': 'printing', 'tuition centre': 'tuition', gym: 'gym',
  'yoga studio': 'yoga', 'car repair': 'garage', 'bike repair': 'garage', 'interior designer': 'furniture', florist: 'florist', 'pet shop': 'vet',
  'paint shop': 'hardware', 'sanitary ware shop': 'hardware',
}

const FREE_WORDS: Record<string, string> = {
  'mithai shop': 'sweets', 'Sri Krishna Sweets': 'sweets', 'sweet stall': 'sweets', 'Indian sweet shop': 'sweets', 'Confectionery store': 'sweets',
  'Candy store': 'sweets', 'ghee sweets and savouries': 'sweets', namkeen: 'snacks', 'chaat corner': 'snacks', 'Dessert shop': 'dessert',
  'cake shop': 'bakery', 'kalyana mandapam': 'events', 'marriage hall': 'events', 'AC service': 'appliance', 'RO water purifier service': 'appliance',
  'tuition centre': 'tuition', 'NEET coaching': 'tuition', 'beauty parlour': 'salon', 'bridal makeup': 'salon', "men's salon": 'barber',
  'two wheeler service': 'garage', 'tyre shop': 'garage', 'mobile shop': 'mobile', 'tiffin service': 'tiffin', 'biryani point': 'restaurant',
  'hotel and restaurant': 'restaurant', 'veg hotel': 'restaurant', 'gold covering': 'jeweller', 'pawn broker': 'professional', 'homestay': 'stay',
  'dental care': 'dental', 'homeo clinic': 'clinic', 'medicals': 'pharmacy', 'play school': 'playschool', 'dance classes': 'arts',
  'driving school': 'driving', 'event decorators': 'events', 'xerox shop': 'printing', 'plant nursery': 'florist', 'kirana store': 'grocery',
}

describe('kinds of business and their designs', () => {
  it('every kind has fitting designs, two at least, and fitting designs with a picture', () => {
    for (const kind of [...TRADE_KINDS, ...GENERAL_KINDS]) {
      const ds = fitting(kind)
      expect(ds.length, kind.id).toBeGreaterThanOrEqual(2)
      expect(kind.looks.length, kind.id).toBeGreaterThan(0)
      expect(kind.photos.every(q => q.length > 0), kind.id).toBe(true)
      expect(kind.subjects.length, kind.id).toBe(3)
    }
    expect(showcaseDesigns().length).toBeLessThan(50)
  })

  it('every Google type of a kind lands on it, by its type and by its category alone', () => {
    const cases = TRADE_KINDS.flatMap(kind =>
      kind.google.flatMap((type): [string, string, string][] => [
        [type, kindOfBusiness({ google: [type] }).id, kind.id],
        [`"${category(type)}"`, kindOfBusiness({ category: category(type) }).id, kind.id],
      ])
    )
    expect(misses(cases)).toEqual([])
  })

  it('the other Google types land on the nearest fitting kind', () => {
    expect(misses(Object.entries(MORE_TYPES).map(([type, id]) => [type, kindOfBusiness({ category: category(type), google: [type] }).id, id]))).toEqual([])
  })

  it('our list of trades and free words land on their kind', () => {
    expect(misses(Object.entries({ ...OUR_LIST, ...FREE_WORDS }).map(([words, id]) => [words, kindOfBusiness({ category: words }).id, id]))).toEqual([])
  })

  it('an unknown trade takes the nearest kind of its trade, else the general one, never an arbitrary one', () => {
    expect(kindOfBusiness({ category: 'Xyz enterprises' }).id).toBe('general')
    expect(kindOfBusiness({ category: 'Xyz enterprises' }, 'food').id).toBe('restaurant')
    expect(kindOfBusiness({ category: 'Xyz enterprises' }, 'shop').id).toBe('general-shop')
    expect(kindOfBusiness({ category: 'Xyz enterprises', services: ['Kaju katli', 'Mysore pak'] }).id).toBe('sweets')
    expect(kindOfBusiness({ name: 'Annapoorna Sweets' }).id).toBe('sweets')
  })

  it('sweets and snacks have designs of their own; no other kind wears them', () => {
    const sweets = fitting(kindOfBusiness({ category: 'sweet shop' })).map(d => d.id)
    expect(sweets).toEqual(expect.arrayContaining(['bazaar-sweets', 'crafted-sweets']))
    expect(fitting(kindOfBusiness({ category: 'namkeen' })).map(d => d.id)).toContain('bazaar-sweets')
    for (const kind of TRADE_KINDS.filter(k => !['sweets', 'snacks'].includes(k.id))) expect(fitting(kind).some(d => d.id.endsWith('-sweets')), kind.id).toBe(false)
  })
})

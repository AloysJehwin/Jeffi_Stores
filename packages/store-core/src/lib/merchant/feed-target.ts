import { currencyDigits } from '@jeffi/i18n'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'
import { ANY_COUNTRY, zoneCharge, type ShippingZone } from '@/lib/shipping/zones'

// Where a store's product feeds sell, and in what money: its own country and currency. The feed label is the country,
// so an Indian store's items keep the ids they have in Merchant Center. Abroad each item also carries its delivery to
// that country, priced by the store's zones the way checkout prices one unit. Pure: the loader is feed-plan.

export interface FeedTarget {
  /** ISO code of the country the items are sold in. */
  country: string
  currency: string
  feedLabel: string
}

export function feedTarget(region: Pick<StoreRegion, 'country' | 'currency'> = INDIA_REGION): FeedTarget {
  const country = String(region.country || INDIA_REGION.country).toUpperCase()
  return { country, currency: String(region.currency || INDIA_REGION.currency).toUpperCase(), feedLabel: country }
}

export const INDIA_FEED: FeedTarget = Object.freeze(feedTarget())

/** What prices an item's delivery abroad. */
export interface FeedDelivery {
  /** The zone that takes the whole home country, if one does. */
  zone: ShippingZone | null
  /** The store's weight for an item weighed 0. */
  defaultGrams: number
}

export interface FeedPlan {
  target: FeedTarget
  /** Null for India, whose feeds keep the delivery lines they always had. */
  abroad: FeedDelivery | null
}

export const INDIA_PLAN: FeedPlan = Object.freeze({ target: INDIA_FEED, abroad: null })

/** "12.50 EUR", as feed price fields take it; a currency without minor units has none ("1500 JPY"). */
export const feedAmount = (amount: number, currency: string) => `${amount.toFixed(currencyDigits(currency))} ${currency}`

/** A Merchant API price; a currency without minor units goes whole. */
export function feedPrice(amount: number, currency: string): { amountMicros: string; currencyCode: string } {
  const value = currencyDigits(currency) === 0 ? Math.round(amount) : amount
  return { amountMicros: String(Math.round(value * 1_000_000)), currencyCode: currency }
}

/** The zone that prices delivery anywhere in the country: the first active one that takes it, unless that one is
 *  limited to some postcodes. Then those areas price differently and a single line would misstate them (Google
 *  advises against overlapping delivery lines), so there is none. */
export function homeZone(zones: readonly ShippingZone[], country: string): ShippingZone | null {
  const code = String(country ?? '').trim().toUpperCase()
  const first = zones
    .filter(z => z.isActive && (z.countries.includes(code) || z.countries.includes(ANY_COUNTRY)))
    .sort((a, b) => a.sortOrder - b.sortOrder)[0]
  return first && !first.postcodes.length ? first : null
}

// What checkout's query weighs a variant at when neither it nor its product has a weight.
const UNWEIGHED_GRAMS = 500

/** `weighs`: how many times that weight the item is sold by (feed-rows), 1 when not set. */
type Weighed = { weight_grams?: unknown; weighs?: number } | null | undefined

/** One unit's weight as checkout weighs it abroad: a variant falls back to its product's weight, then 500 g; a weight
 *  that is missing, 0 or unreadable counts as the store's default product weight. */
export function unitGrams(item: { product: Weighed; variant?: Weighed }, defaultGrams: number): number {
  const raw = item.variant ? (item.variant.weight_grams ?? item.product?.weight_grams ?? UNWEIGHED_GRAMS) : item.product?.weight_grams
  const w = parseFloat(String(raw))
  return Number.isFinite(w) && w > 0 ? w : defaultGrams
}

export const FEED_SERVICE = 'Standard'

export interface FeedShipping {
  country: string
  service: string
  price: number
}

/** An item's delivery to the store's country, or null: India, no zone takes the whole country, or the item is
 *  heavier than the zone's heaviest band (checkout would refuse it). `price` is the selling price, which the zone's
 *  free delivery threshold reads as the subtotal. */
export function feedShipping(plan: FeedPlan, item: { product: Weighed; variant?: Weighed; price: number }): FeedShipping | null {
  const zone = plan.abroad?.zone
  if (!plan.abroad || !zone) return null
  const weightGrams = unitGrams(item, plan.abroad.defaultGrams) * ((item.variant ?? item.product)?.weighs ?? 1)
  const priced = zoneCharge(zone, { weightGrams, subtotal: item.price, currency: plan.target.currency })
  return priced ? { country: plan.target.country, service: FEED_SERVICE, price: priced.charge } : null
}

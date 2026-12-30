// The store's region: country, currency, time zone, tax regime and the month its financial year starts. Kept in
// site_settings, where provisioning copies the control plane's tenants row; anything missing or invalid reads India, so a
// store that never set a region sees no change. Pure, so the Next apps (store-core's store-region-server reads it), the
// Fastify services and client code all parse it the same way.
import { DEFAULT_CURRENCY, TIME_ZONE } from './config'
import { countryInfo } from './countries'
import { isSupportedStoreCurrency } from './currency'
import { isValidTimeZone, zonedParts } from './tz'

export type TaxRegime = 'in_gst' | 'simple' | 'none'

export const TAX_REGIMES: readonly TaxRegime[] = Object.freeze<TaxRegime[]>(['in_gst', 'simple', 'none'])

export interface StoreRegion {
  country: string
  currency: string
  timeZone: string
  taxRegime: TaxRegime
  fyStartMonth: number
  isIndia: boolean
  /** Only on a store that charges a tax of its own (`simple`): whether its prices hold it already. */
  pricesIncludeTax?: boolean
}

// The platform's default currency and zone are India's.
export const INDIA_REGION: StoreRegion = Object.freeze<StoreRegion>({
  country: 'IN', currency: DEFAULT_CURRENCY, timeZone: TIME_ZONE, taxRegime: 'in_gst', fyStartMonth: 4, isIndia: true,
})

export const REGION_KEYS = Object.freeze({
  country: 'store_country',
  currency: 'store_currency',
  timeZone: 'store_time_zone',
  taxRegime: 'tax_regime',
  fyStartMonth: 'store_fy_start_month',
  pricesIncludeTax: 'prices_include_tax',
} as const)

const MONTH = /^(?:0?[1-9]|1[0-2])$/

/** Where price tags leave the tax out and the till adds it. */
export const taxAddedAtCheckout = (country: string): boolean => country === 'US' || country === 'CA'

/** What stands beside a price abroad, a key of common.tax: that it holds the tax, or with `onTop` that checkout adds it;
 *  with `delivery` also that delivery is extra. The web shop, the business portal and the app all ask here. */
export function priceNote(
  region: Pick<StoreRegion, 'isIndia' | 'taxRegime' | 'pricesIncludeTax'> | undefined,
  { onTop = false, delivery = false }: { onTop?: boolean; delivery?: boolean } = {}
): 'included' | 'includedDelivery' | 'atCheckout' | 'atCheckoutDelivery' | 'delivery' | null {
  if (region?.isIndia !== false) return null
  if (region.taxRegime !== 'simple') return delivery ? 'delivery' : null
  if (region.pricesIncludeTax !== false) return delivery ? 'includedDelivery' : 'included'
  // A price without its tax says so where checkout is near, and says nothing in a list.
  return !onTop ? null : delivery ? 'atCheckoutDelivery' : 'atCheckout'
}

const isTaxRegime = (value: string): value is TaxRegime => (TAX_REGIMES as readonly string[]).includes(value)

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

// Intl takes a zone in any case: answer the country table's spelling when the name is one of its zones. Never Intl's
// resolved name, which can differ (V8 resolves Asia/Kolkata to Asia/Calcutta).
function canonicalZone(zone: string, country: string): string | null {
  if (!isValidTimeZone(zone)) return null
  const lower = zone.toLowerCase()
  return countryInfo(country)?.timeZones.find(z => z.toLowerCase() === lower) ?? zone
}

/** Each value stands alone: an unknown country, an unsupported currency or zone, or a month outside 1-12 reads India's. */
export function parseStoreRegion(values: Record<string, string | null | undefined>): StoreRegion {
  const v = values ?? {}
  const code = text(v[REGION_KEYS.country]).toUpperCase()
  const country = countryInfo(code) ? code : INDIA_REGION.country
  const isIndia = country === INDIA_REGION.country
  const currency = text(v[REGION_KEYS.currency]).toUpperCase()
  const timeZone = text(v[REGION_KEYS.timeZone])
  const month = text(v[REGION_KEYS.fyStartMonth])
  const regime = text(v[REGION_KEYS.taxRegime])
  const included = text(v[REGION_KEYS.pricesIncludeTax]).toLowerCase()
  return Object.freeze<StoreRegion>({
    country,
    currency: isSupportedStoreCurrency(currency) ? currency : INDIA_REGION.currency,
    timeZone: canonicalZone(timeZone, country) ?? INDIA_REGION.timeZone,
    // Indian GST never applies outside India: there a missing or Indian regime reads none.
    taxRegime: isTaxRegime(regime) && (regime !== 'in_gst' || isIndia) ? regime : isIndia ? INDIA_REGION.taxRegime : 'none',
    fyStartMonth: MONTH.test(month) ? Number(month) : INDIA_REGION.fyStartMonth,
    isIndia,
    ...(regime === 'simple' && { pricesIncludeTax: included ? included === 'true' : !taxAddedAtCheckout(country) }),
  })
}

/**
 * What a new store in that country starts with; a country the table doesn't know gets India's. The three-decimal dinars
 * are not store currencies (money columns hold two decimals), so those countries start in USD.
 */
export function defaultsForCountry(country: string): Omit<StoreRegion, 'country' | 'isIndia'> {
  const code = text(country).toUpperCase()
  const { currency, timeZone, taxRegime, fyStartMonth } = INDIA_REGION
  const info = code === INDIA_REGION.country ? null : countryInfo(code)
  if (!info) return { currency, timeZone, taxRegime, fyStartMonth }
  return {
    currency: isSupportedStoreCurrency(info.currency) ? info.currency : 'USD',
    timeZone: info.timeZones.find(zone => isValidTimeZone(zone)) ?? 'UTC',
    taxRegime: 'none',
    fyStartMonth: Number.isInteger(info.fyStartMonth) && info.fyStartMonth >= 1 && info.fyStartMonth <= 12 ? info.fyStartMonth : 1,
  }
}

const twoYears = (start: number): string => `${String(start).slice(2)}-${String(start + 1).slice(2)}`

/** India: exactly getFinancialYear(), '26-27'. Elsewhere by fyStartMonth in the store's zone; a January start reads '2026'. */
export function storeFinancialYear(date: Date, region: StoreRegion): string {
  // @jeffi/gst's getFinancialYear() to the letter (April, the server's clock), so an Indian store keeps its invoice series.
  if (region.isIndia) return twoYears(date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1)
  const { year, month } = zonedParts(region.timeZone, date)
  if (region.fyStartMonth === 1) return String(year)
  return twoYears(month >= region.fyStartMonth ? year : year - 1)
}

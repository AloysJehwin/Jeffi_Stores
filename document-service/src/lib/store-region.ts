// The store's region for documents, read with the rest of the settings (one cached query), and what it means for a
// line's tax, an invoice number's year and an address staff type in. getStoreRegion never throws: settings that can't
// be read give India, as parseStoreRegion reads a store that never set a region.
import { INDIA_REGION, REGION_KEYS, countryInfo, parseStoreRegion, storeFinancialYear, zonedParts, type StoreRegion } from '@jeffi/i18n'
import { controlPlanePool } from '@jeffi/tenancy'
import { getFinancialYear } from './gst'
import { getSiteControls } from './site-controls'

export async function getStoreRegion(): Promise<StoreRegion> {
  try {
    return (await getSiteControls()).region ?? INDIA_REGION
  } catch {
    return INDIA_REGION
  }
}

const TENANT_TTL_MS = 60_000
const tenantRegions = new Map<string, { at: number; region: StoreRegion }>()

/** The public API's caller has no store settings: its region is its control-plane tenants row, kept a minute (a bulk
 * job asks once per document). India when unread, and that is not kept. */
export async function tenantRegion(tenantId: string): Promise<StoreRegion> {
  const kept = tenantRegions.get(tenantId)
  if (kept && Date.now() - kept.at < TENANT_TTL_MS) return kept.region
  try {
    const r = await controlPlanePool().query(
      'SELECT country, currency, time_zone, tax_regime, fy_start_month FROM tenants WHERE id = $1',
      [tenantId]
    )
    const row = r.rows[0]
    const region = row
      ? parseStoreRegion({
          [REGION_KEYS.country]: row.country,
          [REGION_KEYS.currency]: row.currency,
          [REGION_KEYS.timeZone]: row.time_zone,
          [REGION_KEYS.taxRegime]: row.tax_regime,
          [REGION_KEYS.fyStartMonth]: row.fy_start_month == null ? null : String(row.fy_start_month),
        })
      : INDIA_REGION
    tenantRegions.set(tenantId, { at: Date.now(), region })
    return region
  } catch {
    return INDIA_REGION
  }
}

/** An invoice number's year: India keeps getFinancialYear() to the letter, elsewhere the store's own year in its zone. */
export function documentFinancialYear(date: Date, region: StoreRegion): string {
  return region.isIndia ? getFinancialYear(date) : storeFinancialYear(date, region)
}

/** An address staff type in is in the store's own country: its columns default to India. */
export function addressCountry(region: Pick<StoreRegion, 'country'>): [country: string, countryCode: string] {
  return [countryInfo(region.country)?.english ?? region.country, region.country]
}

/** 18% only when the line names no rate: 0, '0' and '0.00' are a rate of zero. */
export function lineGstRate(rate: number | string | null | undefined, fallback = 18): number {
  if (rate == null || (typeof rate === 'string' && rate.trim() === '')) return fallback
  const n = typeof rate === 'number' ? rate : parseFloat(rate)
  return Number.isFinite(n) ? n : fallback
}

/** Only Indian GST adds tax to a typed price or takes it out of one: under any other regime the price is the price. */
export const chargesGst = (region: Pick<StoreRegion, 'taxRegime'>): boolean => region.taxRegime === 'in_gst'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** QT/{FY}/{MON}/: the month, and the financial year it falls in, on the store's calendar (India: QT/26-27/DEC/). */
export function quoteNumberPrefix(now: Date, region: Pick<StoreRegion, 'timeZone' | 'fyStartMonth'>): string {
  const { year, month } = zonedParts(region.timeZone, now)
  const start = month >= region.fyStartMonth ? year : year - 1
  const fy = region.fyStartMonth === 1 ? String(year) : `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`
  return `QT/${fy}/${MONTHS[month - 1]}/`
}

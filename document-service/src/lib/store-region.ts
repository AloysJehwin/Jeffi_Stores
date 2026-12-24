// The store's region for documents, read with the rest of the settings (one cached query), and what it means for a
// line's tax, an invoice number's year and an address staff type in. getStoreRegion never throws: settings that can't
// be read give India, as parseStoreRegion reads a store that never set a region.
import { INDIA_REGION, countryInfo, storeFinancialYear, type StoreRegion } from '@jeffi/i18n'
import { getFinancialYear } from './gst'
import { getSiteControls } from './site-controls'

export async function getStoreRegion(): Promise<StoreRegion> {
  try {
    return (await getSiteControls()).region ?? INDIA_REGION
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

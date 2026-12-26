import { currencyDigits, numberTagFor, zonedToday } from '@jeffi/i18n'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'
import { countryNameFor } from '@/lib/shared/address-formats'

// What a store's paper takes from its region: the day it shows, how its amounts print and whether Indian GST prints.
// document-service/src/lib/doc-region.ts keeps the same rules for the papers it draws.

/** The store a paper is printed for; India's when a caller names none. */
export type DocumentRegion = Pick<StoreRegion, 'country' | 'currency' | 'timeZone' | 'taxRegime'>

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The calendar day a moment (or now) falls on in the store's zone; a plain day stays as given. */
export function documentDay(value: Date | string | null | undefined, timeZone: string): string {
  if (typeof value === 'string' && DAY.test(value)) return value
  const at = value ? new Date(value) : new Date()
  return Number.isNaN(at.getTime()) ? String(value) : zonedToday(timeZone, at)
}

/** Only Indian GST prints GSTIN, HSN and CGST/SGST/IGST. */
export const chargesGst = (region: Pick<StoreRegion, 'taxRegime'>): boolean => region.taxRegime === 'in_gst'

/** Amounts without the currency, in its digits and grouping (INR 1,23,456.00, EUR 123,456.00, JPY 1,235). */
export function amountFormat(currency: string): (n: number) => string {
  const tag = numberTagFor(currency, 'en')
  const digits = currencyDigits(currency)
  return n => Number(n).toLocaleString(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** An amount with its currency: rupees with the paper's own mark, as it always printed them; the ISO code before the rest. */
export function priceText(currency: string, rupees: string): (n: number) => string {
  const amount = amountFormat(currency)
  return currency === INDIA_REGION.currency ? n => `${rupees}${amount(n)}` : n => `${currency} ${amount(n)}`
}

/** The company behind the shop's name, for a paper abroad; '' where both are one name, and in India. */
export function companyBehind(b: { tradeName: string; legalName: string }, country: string): string {
  const legal = b.legalName.trim()
  return country === INDIA_REGION.country || !b.tradeName || legal.toLowerCase() === b.tradeName.trim().toLowerCase() ? '' : legal
}

/** A one-line address as typed; abroad it ends with its country, as post across a border is addressed. */
export function addressLine(address: string, country: string): string {
  const parts = address.split(',').map(s => s.trim()).filter(Boolean)
  if (country === INDIA_REGION.country || parts.length === 0) return address
  const name = countryNameFor(country)
  const last = parts[parts.length - 1].toLowerCase()
  return last === name.toLowerCase() || last === country.toLowerCase() ? address : `${address.trim()}, ${name}`
}

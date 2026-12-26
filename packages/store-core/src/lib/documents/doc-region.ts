import { addressLine, amountFormat, paperMoney, zonedToday } from '@jeffi/i18n'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'

// What a store's paper takes from its region: the day it shows, how its amounts print and whether Indian GST prints.
// document-service/src/lib/doc-region.ts keeps the same rules for the papers it draws; how amounts, units and the
// seller's country are written both share.
export { paperUnit, unitIn } from '@jeffi/api-contracts'
export { addressLine, amountFormat, fittedSize, numberLocale, quantityFormat } from '@jeffi/i18n'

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

/** An amount with its currency: rupees after the paper's own mark, as they always printed; the rest as paperMoney. */
export function priceText(currency: string, rupees: string, locale = 'en'): (n: number) => string {
  if (currency !== INDIA_REGION.currency) return paperMoney(currency, currency, locale)
  const amount = amountFormat(currency)
  return n => `${rupees}${amount(n)}`
}

/** The store's address in one line with its state (`city`), said once: an address saved whole holds it, abroad with its country. */
export function storeAddressText(store: { address: string; city: string }, country: string, locale = 'en'): string {
  const whole = country !== INDIA_REGION.country && !!store.address && addressLine(store.address, country) === store.address
  const state = ` ${store.city.trim().toLowerCase()}`
  // It ends a part of the address, with or without the PIN behind it: "Karnataka 560001", not "Karnataka Bank Road".
  const named = store.address.split(',').some(part => ` ${part.replace(/[\d\s.–-]+$/, '').trim().toLowerCase()}`.endsWith(state))
  return addressLine([store.address, whole || named ? '' : store.city].filter(Boolean).join(', '), country, locale)
}

/** The company behind the shop's name, for a paper abroad; '' where both are one name, and in India. */
export function companyBehind(b: { tradeName: string; legalName: string }, country: string): string {
  const legal = b.legalName.trim()
  return country === INDIA_REGION.country || !b.tradeName || legal.toLowerCase() === b.tradeName.trim().toLowerCase() ? '' : legal
}

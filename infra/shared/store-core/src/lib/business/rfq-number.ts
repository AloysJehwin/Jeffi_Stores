import { zonedParts } from '@jeffi/i18n'
import { storeFinancialYear, type StoreRegion } from '@/lib/region/store-region'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** The series a request for quotation is numbered in: RFQ/26-27/DEC/ in India, RFQ/2026/DEC/ where the year starts in January. */
export function rfqSeries(now: Date, region: StoreRegion): string {
  // An Indian store's month stays the server's, as its year does.
  const month = region.isIndia ? now.getMonth() : zonedParts(region.timeZone, now).month - 1
  return `RFQ/${storeFinancialYear(now, region)}/${MONTHS[month]}/`
}

import { DEFAULT_CURRENCY, currencyDigits } from '@jeffi/i18n'
import type { SampleCatalog } from '@/lib/site/data'

// What ₹100 of a starter product costs in each currency: round figures for made-up goods, not an exchange rate.
// Every country open for sign-up is here (signup-countries.ts); a currency that is missing gets no starter products.
const PER_100_RUPEES: Record<string, number> = {
  USD: 1.2, EUR: 1.1, GBP: 0.95, CHF: 1.1, CAD: 1.6, AUD: 1.8, NZD: 2, SGD: 1.55, HKD: 9.3, AED: 4.4, SAR: 4.5, QAR: 4.4,
  MYR: 5, THB: 39, PHP: 68, IDR: 19500, VND: 31000, JPY: 180, KRW: 1650, TWD: 38, CNY: 8.5, ILS: 4.2, ZAR: 21, SEK: 11.5,
  NOK: 12, DKK: 8, PLN: 4.4, CZK: 26, HUF: 420, RON: 5.3, BRL: 6.4, MXN: 21, LKR: 360, BDT: 145, NPR: 160, PKR: 335, KES: 155,
}

/** A starter product's rupee price as a shop in `currency` would write it: €26.99, ¥4,500. Null when it has no figure. */
export function samplePrice(rupees: number, currency: string): number | null {
  if (currency === DEFAULT_CURRENCY) return rupees
  const per = PER_100_RUPEES[currency]
  if (!per) return null
  const v = (rupees * per) / 100
  if (currencyDigits(currency) === 0 || v >= 1000) {
    const step = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1)
    return Math.round(v / step) * step
  }
  return (Math.max(1, Math.round(v)) * 100 - 1) / 100
}

/** A sample catalogue (rupees inside) as a shop in `currency` shows it: converted prices, and no list prices outside
 *  India, as a filled store has none. Unchanged in rupees, or for a currency without a figure. */
export function sampleInCurrency(catalog: SampleCatalog, currency: string): SampleCatalog {
  if (currency === DEFAULT_CURRENCY || samplePrice(100, currency) == null) return catalog
  return { ...catalog, products: catalog.products.map(p => ({ ...p, price: samplePrice(Number(p.price), currency) ?? p.price, mrp: null })) }
}

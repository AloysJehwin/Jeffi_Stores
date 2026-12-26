// How a paper, its online page and its mail write amounts, quantities and the country: the same for the papers
// document-service draws and those the store apps draw. English papers and an Indian store's keep their form.
import { LOCALES, intlTag } from './config'
import { countryName } from './countries'
import { currencyDigits, currencySymbol, numberTagFor } from './currency'
import { formatMoney } from './format'
import { INDIA_REGION } from './store-region'

/** The language a paper writes its numbers, units and countries in: its own abroad, as the shop does; an Indian store's
 *  papers keep the marks they always printed. */
export const numberLocale = (locale: string, country: string): string => (country === INDIA_REGION.country ? 'en' : locale)

/** Amounts without the currency, in its digits and grouped as its readers group them (INR 1,23,456.00, EUR 123,456.00,
 *  123.456,00 on a German paper: `locale` from numberLocale). */
export function amountFormat(currency: string, locale = 'en'): (n: number) => string {
  const tag = numberTagFor(currency, locale)
  const digits = currencyDigits(currency)
  return n => Number(n).toLocaleString(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

/** An amount as the online pages and the document mails print it: the currency's sign, digits and grouping (lakhs for the
 *  rupee, €123,456.00, ¥1,235; 123.456,00 € on a German page). */
export function pageMoney(currency: string, locale = 'en'): (n: unknown) => string {
  return n => formatMoney(Number(n), { currency, locale })
}

/** Quantities grouped as the currency's amounts are: exactly `decimals` when given, else up to three. */
export function quantityFormat(currency: string, locale = 'en'): (n: number, decimals?: number) => string {
  const tag = numberTagFor(currency, locale)
  return (n, decimals) =>
    n.toLocaleString(tag, decimals == null ? { maximumFractionDigits: 3 } : { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

// Steer the text direction on a screen; a PDF would print them as boxes.
const MARKS = /[\u200e\u200f\u061c]/g
// Signs the fonts built into a PDF have no glyph for.
const UNDRAWN = /[₩₪₫฿]/

/** A PDF's amount with its currency: `mark` (Rs., or the code) before the figure on English and Indian papers, as they
 *  always printed it; a paper in another language writes it as the shop there does (899,00 €), or with the code where
 *  the sign can't be drawn (1.235 KRW). */
export function paperMoney(currency: string, mark: string, locale = 'en'): (n: number) => string {
  const amount = amountFormat(currency, locale)
  if (locale === 'en' || currency === INDIA_REGION.currency) return n => `${mark} ${amount(n)}`
  const digits = currencyDigits(currency)
  const money = new Intl.NumberFormat(numberTagFor(currency, locale), {
    style: 'currency',
    currency,
    currencyDisplay: UNDRAWN.test(currencySymbol(currency, locale)) ? 'code' : 'symbol',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return n => money.format(Number(n)).replace(MARKS, '')
}

/** A percentage of up to `decimals` (8,33 %, as the paper's tax lines write theirs); English and Indian papers keep their
 *  fixed ones (8.33%). */
export const paperPercent = (n: number, decimals: number, locale = 'en'): string =>
  locale === 'en'
    ? `${n.toFixed(decimals)}%`
    : new Intl.NumberFormat(intlTag(locale), { style: 'percent', maximumFractionDigits: decimals }).format(n / 100).replace(MARKS, '')

/** The font size at which `text` fits `width` on one line: `size`, or a little smaller for a long figure. */
export function fittedSize(doc: { fontSize(size: number): unknown; widthOfString(text: string): number }, text: string, width: number, size: number): number {
  doc.fontSize(size)
  const wide = doc.widthOfString(text)
  return wide > width ? Math.floor((size * width * 10) / wide) / 10 : size
}

/** The seller's address lines; abroad its country closes them, as post across a border is addressed. A store there is set
 *  up with its country in English, which a paper in another language names in its own (Deutschland). */
export function withCountry(lines: string[], country: string, locale = 'en'): string[] {
  if (country === INDIA_REGION.country || lines.length === 0) return lines
  const last = (lines[lines.length - 1] ?? '').trim().toLowerCase()
  const names = (l: string) => countryName(country, l).toLowerCase() === last
  if (locale !== 'en' && names('en')) return [...lines.slice(0, -1), countryName(country, locale)]
  return last === country.toLowerCase() || LOCALES.some(names) ? lines : [...lines, countryName(country, locale)]
}

/** A one-line address as typed; abroad it ends with its country. */
export function addressLine(address: string, country: string, locale = 'en'): string {
  const parts = address.split(',').map(s => s.trim()).filter(Boolean)
  const closed = withCountry(parts, country, locale)
  if (closed === parts) return address
  return closed.length > parts.length ? `${address.trim()}, ${closed[parts.length]}` : closed.join(', ')
}

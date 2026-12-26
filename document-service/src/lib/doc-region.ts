import { isUnitSymbol, normUnit, unitSymbol } from '@jeffi/api-contracts'
import { DATE_FORMAT, DEFAULT_CURRENCY, INDIA_REGION, calendarDay, currencyDigits, formatDate, formatMoney, numberTagFor, roundMoney, startOfZonedDay, zonedToday, type StoreRegion, type Translate } from '@jeffi/i18n'
import { countryName } from './address-lines'
import type { DocText } from './doc-text'
import { round2 } from './gst'

// What a store's document takes from its region: the day it shows, how its amounts print, whether Indian GST prints,
// and how the seller's address ends.

/** The store a document is issued from: India's when a caller names none. */
export type DocumentRegion = Pick<StoreRegion, 'country' | 'currency' | 'timeZone' | 'taxRegime'>

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** The calendar day a moment (or today) falls on in the store's zone; a plain day stays as given. */
export function documentDay(value: Date | string | null | undefined, timeZone: string): string {
  if (typeof value === 'string' && DAY.test(value)) return value
  const at = value ? new Date(value) : new Date()
  return Number.isNaN(at.getTime()) ? String(value) : zonedToday(timeZone, at)
}

/** A typed day saved into a timestamp: twelve hours after it starts in the store's zone, so the column keeps that day
 * there (a bare day is midnight UTC, the day before west of it). Anything that is not a calendar day stays as given. */
export function dayAtNoon(day: string, timeZone: string): Date | string {
  if (!DAY.test(day)) return day
  try {
    return new Date(startOfZonedDay(timeZone, day).getTime() + 12 * 3600_000)
  } catch {
    return day
  }
}

/** A DATE column's day (node-postgres hands it over as the server's midnight); what is no date stays as it is. */
export function columnDay(value: Date | string): string {
  return Number.isNaN(new Date(value).getTime()) ? String(value) : calendarDay(value)
}

/** Only Indian GST adds tax to a typed price or takes it out of one; only its documents print GSTIN, HSN and CGST/SGST/IGST. */
export const chargesGst = (region: Pick<StoreRegion, 'taxRegime'>): boolean => region.taxRegime === 'in_gst'

// Amounts at the currency's minor unit, as store-core's lib/orders/store-money does. INR keeps round2 (toFixed): it and
// roundMoney differ by a paisa on some GST amounts, so Indian documents never move. No currency is the columns' INR.
const moneyCode = (currency: string | null | undefined): string =>
  (typeof currency === 'string' ? currency.trim().toUpperCase() : '') || DEFAULT_CURRENCY

/** INR (or none): amounts keep the rupee rules, round2 and the plain products, for where a formula has no other form. */
export const roundsAsRupees = (currency: string | null | undefined): boolean => moneyCode(currency) === DEFAULT_CURRENCY

/** round2 for INR, roundMoney for the rest (whole yen for JPY). */
export function roundStoreMoney(amount: number, currency: string | null | undefined): number {
  return roundsAsRupees(currency) ? round2(amount) : roundMoney(amount, moneyCode(currency))
}

/** A line amount the code keeps unrounded: INR keeps it, the rest round at their minor unit so lines add up to the total. */
export function roundStoreLine(amount: number, currency: string | null | undefined): number {
  return roundsAsRupees(currency) ? amount : roundMoney(amount, moneyCode(currency))
}

/** The language a paper writes its numbers in: its own abroad, as the shop does; an Indian store's papers keep the marks
 *  they always printed. */
export const numberLocale = (locale: string, country: string): string => (country === INDIA_REGION.country ? 'en' : locale)

/** Amounts without the currency, in its digits and grouped as its readers group them (INR 1,23,456.00, EUR 123,456.00,
 *  123.456,00 on a German paper: `locale` from numberLocale). */
export function amountFormat(currency: string, locale = 'en'): (n: number) => string {
  const tag = numberTagFor(currency, locale)
  const digits = currencyDigits(currency)
  return n => n.toLocaleString(tag, { minimumFractionDigits: digits, maximumFractionDigits: digits })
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

/** A PDF's amount with its currency: `mark` (Rs., or the code) before the figure on English and Indian papers, as they
 *  always printed it; a paper in another language writes it as the shop there does (899,00 €), without the marks that
 *  only steer a screen's text direction. */
export function paperMoney(currency: string, mark: string, locale = 'en'): (n: number) => string {
  const amount = amountFormat(currency, locale)
  if (locale === 'en' || currency === INDIA_REGION.currency) return n => `${mark} ${amount(n)}`
  const money = pageMoney(currency, locale)
  return n => money(n).replace(/[\u200e\u200f\u061c]/g, '')
}

/** The font size at which `text` fits `width` on one line: `size`, or a little smaller for a long figure. */
export function fittedSize(doc: { fontSize(size: number): unknown; widthOfString(text: string): number }, text: string, width: number, size: number): number {
  doc.fontSize(size)
  const wide = doc.widthOfString(text)
  return wide > width ? Math.floor((size * width * 10) / wide) / 10 : size
}

/** A line's unit on a paper: India's codes (NOS, KG) and English ones as before; in another language the shop's word
 *  (Stk., ud., pce) from `units` (ui.units), area and volume symbols and the store's own words as written. */
export function paperUnit(unit: string | null | undefined, india: boolean, units?: Translate | null): string {
  if (india || !units) return unit ? unit.toUpperCase() : india ? 'NOS' : 'UNIT'
  if (isUnitSymbol(unit)) return unitSymbol(unit)
  const key = normUnit(unit || 'pc')
  // i18n-keys: ui.units.*
  return /^[a-z]+$/.test(key) && units.has(key) ? units(key) : (unit ?? '')
}

/** A calendar day as the online pages write it in English: '15 Jan 2026'. */
export const pageDay = (day: string, timeZone: string): string => formatDate(day, 'en', DATE_FORMAT, timeZone)

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** The Tally layout's date for a calendar day: '5-Dec-26' on invoices, '05-Dec-2026' on quotations. */
export function tallyDate(day: string, fullYear = false): string {
  if (!DAY.test(day)) return day
  const [y, m, d] = day.split('-')
  return fullYear ? `${d}-${MONTHS[Number(m) - 1]}-${y}` : `${Number(d)}-${MONTHS[Number(m) - 1]}-${y.slice(2)}`
}

/** The company behind the shop's name, for the seller's block of a paper abroad (an invoice there names it in full);
 *  '' where both are one name, and in India, whose papers name the shop. */
export function companyBehind(b: { tradeName: string; legalName: string }, country: string): string {
  const legal = b.legalName.trim()
  return country === INDIA_REGION.country || !b.tradeName || legal.toLowerCase() === b.tradeName.trim().toLowerCase() ? '' : legal
}

const IBAN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/i

/** What a bank block abroad calls the account number: an IBAN by its own name. */
export const accountWord = (account: string | null | undefined, t: DocText['t']): string =>
  IBAN.test((account ?? '').replace(/\s/g, '')) ? 'IBAN' : t('page.accountNo')

/** The seller's address lines; abroad its country closes them, as post across a border is addressed. */
export function withCountry(lines: string[], country: string): string[] {
  if (country === INDIA_REGION.country || lines.length === 0) return lines
  const name = countryName(country)
  const last = (lines[lines.length - 1] ?? '').trim().toLowerCase()
  return last === name.toLowerCase() || last === country.toLowerCase() ? lines : [...lines, name]
}

/** A one-line address as typed; abroad it ends with its country. */
export function addressLine(address: string, country: string): string {
  const parts = address.split(',').map(s => s.trim()).filter(Boolean)
  const closed = withCountry(parts, country)
  return closed === parts ? address : `${address.trim()}, ${closed[closed.length - 1]}`
}

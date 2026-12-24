// Store currencies: which are offered, their minor units, rounding, and the Intl tag amounts are written with.
// Digits follow ISO 4217, not Intl: the two disagree on a few codes (IQD), and storage and providers follow ISO.
import { DEFAULT_CURRENCY, asLocale, intlTag } from './config'

// Every default currency in countries.ts except the three-decimal dinars (BHD, IQD, JOD, KWD, LYD, OMR, TND), since money
// columns hold two decimals. A list rather than derived, so a country changing currency never drops a store's code.
export const SUPPORTED_STORE_CURRENCIES: readonly string[] = Object.freeze([
  'AED', 'AFN', 'ALL', 'AMD', 'AOA', 'ARS', 'AUD', 'AWG', 'AZN', 'BAM', 'BBD', 'BDT', 'BIF', 'BMD', 'BND', 'BOB',
  'BRL', 'BSD', 'BTN', 'BWP', 'BYN', 'BZD', 'CAD', 'CDF', 'CHF', 'CLP', 'CNY', 'COP', 'CRC', 'CUP', 'CVE', 'CZK',
  'DJF', 'DKK', 'DOP', 'DZD', 'EGP', 'ERN', 'ETB', 'EUR', 'FJD', 'FKP', 'GBP', 'GEL', 'GHS', 'GIP', 'GMD', 'GNF',
  'GTQ', 'GYD', 'HKD', 'HNL', 'HTG', 'HUF', 'IDR', 'ILS', 'INR', 'IRR', 'ISK', 'JMD', 'JPY', 'KES', 'KGS', 'KHR',
  'KMF', 'KPW', 'KRW', 'KYD', 'KZT', 'LAK', 'LBP', 'LKR', 'LRD', 'LSL', 'MAD', 'MDL', 'MGA', 'MKD', 'MMK', 'MNT',
  'MOP', 'MRU', 'MUR', 'MVR', 'MWK', 'MXN', 'MYR', 'MZN', 'NAD', 'NGN', 'NIO', 'NOK', 'NPR', 'NZD', 'PEN', 'PGK',
  'PHP', 'PKR', 'PLN', 'PYG', 'QAR', 'RON', 'RSD', 'RUB', 'RWF', 'SAR', 'SBD', 'SCR', 'SDG', 'SEK', 'SGD', 'SHP',
  'SLE', 'SOS', 'SRD', 'SSP', 'STN', 'SYP', 'SZL', 'THB', 'TJS', 'TMT', 'TOP', 'TRY', 'TTD', 'TWD', 'TZS', 'UAH',
  'UGX', 'USD', 'UYU', 'UZS', 'VES', 'VND', 'VUV', 'WST', 'XAF', 'XCD', 'XCG', 'XOF', 'XPF', 'YER', 'ZAR', 'ZMW',
])

const SUPPORTED = new Set(SUPPORTED_STORE_CURRENCIES)

// ISO 4217 codes with no minor unit. Every other store currency has two.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'])

const normalized = (code: string) => (typeof code === 'string' ? code.trim().toUpperCase() : '')

/** The exact upper-case code, as stored ('USD', not 'usd'). */
export function isSupportedStoreCurrency(code: string): boolean {
  return SUPPORTED.has(code)
}

/** Any case. Three-decimal codes are not store currencies and read as 2. */
export function currencyDigits(code: string): 0 | 2 {
  return ZERO_DECIMAL.has(normalized(code)) ? 0 : 2
}

// Moves the decimal point in the number's own decimal text, so 1.005 becomes 100.5 rather than 100.49999999999999.
function shift(value: number, places: number): number {
  const [digits, exponent = '0'] = String(value).split('e')
  return Number(`${digits}e${Number(exponent) + places}`)
}

/** Whole minor units (cents; yen for JPY), half away from zero. Numeric strings from the database are read as numbers. */
export function toMinorUnits(amount: number, currency: string): number {
  const value = Number(amount)
  if (!Number.isFinite(value)) return value
  const minor = Math.round(shift(Math.abs(value), currencyDigits(currency)))
  return value < 0 && minor !== 0 ? -minor : minor
}

export function fromMinorUnits(minor: number, currency: string): number {
  const value = Number(minor)
  return Number.isFinite(value) ? shift(value, -currencyDigits(currency)) : value
}

/** Half away from zero at the currency's minor unit: 2.675 USD is 2.68, -0.5 JPY is -1. Never -0. */
export function roundMoney(amount: number, currency: string): number {
  return fromMinorUnits(toMinorUnits(amount, currency), currency)
}

/** Intl tag for amounts. INR keeps Indian grouping in every language, as before. Other currencies read the Western way
 * in English ('en-US', since the English tag is Indian) and in each other language's own tag, which has Latin digits. */
export function numberTagFor(currency: string, locale: string): string {
  if ((normalized(currency) || DEFAULT_CURRENCY) === 'INR') return 'en-IN'
  const language = asLocale(locale)
  return language === 'en' ? 'en-US' : intlTag(language)
}

/** For the box in front of a price field and for headers: '₹', '€', '$', or the code when there is no symbol ('AED').
 *  A code that is not a store currency reads as the default one. `locale` matters only for a few signs outside English. */
export function currencySymbol(code: string, locale = 'en'): string {
  const known = normalized(code)
  const currency = SUPPORTED.has(known) ? known : DEFAULT_CURRENCY
  const sign = new Intl.NumberFormat(numberTagFor(currency, locale), { style: 'currency', currency })
    .formatToParts(0)
    .find(p => p.type === 'currency')
  return sign?.value ?? currency
}

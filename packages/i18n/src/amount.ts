// Amounts typed by people: read whichever way round the signs stand, written into a field as the page writes money.
import { currencyDigits, numberTagFor } from './currency'

/** An amount for a field or the clipboard: "913,20" on a German page, "913.20" on an English one, "4950" in yen.
 *  No sign and no grouping, which other apps misread. `minDigits` 0 leaves out decimals a whole amount doesn't need. */
export function typedAmount(amount: number, currency: string, locale: string, minDigits: number = currencyDigits(currency)): string {
  const format = { useGrouping: false, minimumFractionDigits: minDigits, maximumFractionDigits: currencyDigits(currency) }
  return new Intl.NumberFormat(numberTagFor(currency, locale), format).format(amount)
}

// "," groups, in threes or the Indian way (12,34,567), and "." starts the decimals.
const AMOUNT = /^(?:\d*|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d?(?:,\d{2})+,\d{3})(?:\.\d{0,2})?$/

/** "913,20", "913.20", "1.234,50" and "1,234.50" as numbers. One sign with three digits after it ("1.234") groups only
 *  where the page's language groups so. Null for what can't be read safely: ask again. */
export function readTypedAmount(text: string, currency: string, locale: string): number | null {
  const digits = currencyDigits(currency)
  // What groups thousands on the page: "." in German, "," in English, a space in French.
  const group = new Intl.NumberFormat(numberTagFor(currency, locale)).format(1234567).replace(/\d/g, '')[0]
  const s = text
    .trim()
    // An Arabic keyboard's digits, decimal sign and thousands sign.
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, d => String(d.charCodeAt(0) & 15))
    .replace(/\u066b/g, '.')
    .replace(/\u066c/g, ',')
    // Spaces and apostrophes only ever group: "1 234,50", "1'234.50".
    .replace(/^[1-9]\d{0,2}(?:[\s'\u2019]\d{3})+(?!\d)/, whole => whole.replace(/\D/g, ''))
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  const sign = s[last]
  // Of two signs the last starts the decimals, a repeated one groups, and one before three digits goes by the page.
  const both = s.includes('.') && s.includes(',')
  const groups = last >= 0 && !both && (s.indexOf(sign) < last || (s.length - last === 4 && (sign === group || !digits)))
  const plain = (sign === ',') === groups ? s : s.replace(/[.,]/g, c => (c === ',' ? '.' : ','))
  if (!/\d/.test(plain) || !AMOUNT.test(plain)) return null
  const amount = Number(plain.replace(/,/g, ''))
  return digits || Number.isInteger(amount) ? amount : null
}

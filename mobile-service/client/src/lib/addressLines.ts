import { addressCountryCode, addressFormat, countryNameFor } from '../../../../packages/store-core/src/lib/shared/address-formats'

// store-core lib/site/address-lines.ts, which reaches the formats through an alias the app can't resolve.

/** City, region and postcode in the country's order: "10115 Berlin", "Austin, TX 78701". */
export function localityLine(a: { city?: string | null; state?: string | null; postal_code?: string | null }, country: string): string {
  const values = { city: a.city, region: a.state, postcode: a.postal_code }
  let line = ''
  let last: string | null = null
  for (const field of addressFormat(country).fields) {
    if (field === 'line1' || field === 'line2') continue
    const v = String(values[field] ?? '').trim()
    if (!v) continue
    line += last === null ? v : field === 'postcode' || last === 'postcode' ? ` ${v}` : `, ${v}`
    last = field
  }
  return line
}

/** The address's two-letter country: its code, else the country its name gives, else `fallback` (the store's). */
export const addressCountry = (a: { country_code?: string | null; country?: string | null }, fallback: string): string => addressCountryCode(a, fallback)

/** The country's name: the address's own text when it names that country, else the English name. */
export const countryLine = (country: string, current?: string | null): string => countryNameFor(country, current)

import { addressCountryCode, addressFormat, countryNameFor } from '../../../../infra/shared/store-core/src/lib/shared/address-formats'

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

type Located = { city?: string | null; state?: string | null; postal_code?: string | null; country?: string | null; country_code?: string | null }

/** The town's line on an address card: India keeps "City, State PIN", every other country its own order. `home` is the store's country. */
export function townLine(a: Located, home: string): string {
  const country = addressCountry(a, home)
  return country === 'IN' ? `${a.city ?? ''}, ${a.state ?? ''} ${a.postal_code ?? ''}` : localityLine(a, country)
}

/** The country's name under it; null for India, whose cards print none. */
export function countryUnder(a: Located, home: string): string | null {
  const country = addressCountry(a, home)
  return country === 'IN' ? null : countryLine(country, a.country)
}

/** The country's name: the address's own text when it names that country, else the English name. */
export const countryLine = (country: string, current?: string | null): string => countryNameFor(country, current)

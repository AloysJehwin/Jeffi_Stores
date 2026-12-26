import { DEFAULT_LOCALE } from '@jeffi/i18n'
import { addressCountryCode, addressFormat, countryNameIn } from '@/lib/shared/address-formats'

// A saved address (an addresses row or an order's snapshot) on the checkouts' address cards. India's card keeps its own
// "City, State PIN" line; these are the lines for every other country.

export interface AddressLines {
  city?: string | null
  state?: string | null
  postal_code?: string | null
  country?: string | null
  country_code?: string | null
}

/** The address's country code: its own, else read from its country's name, else India. */
export const addressCountry = (a: AddressLines): string => addressCountryCode(a)

/** City, region and postcode in the country's order: "10115 Berlin", "Austin, Texas 78701". */
export function localityLine(a: AddressLines): string {
  const values = { city: a.city, region: a.state, postcode: a.postal_code }
  let line = ''
  let last: string | null = null
  for (const field of addressFormat(addressCountryCode(a)).fields) {
    if (field === 'line1' || field === 'line2') continue
    const v = String(values[field] ?? '').trim()
    if (!v) continue
    line += last === null ? v : field === 'postcode' || last === 'postcode' ? ` ${v}` : `, ${v}`
    last = field
  }
  return line
}

/** A typed address line with what it lacks of town, region and postcode behind it, in the country's order. */
export function withLocality(line: string, place: AddressLines): string {
  const words = (v: string) => ` ${v.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `
  const lacks = (v?: string | null) => (v && !words(line).includes(words(v)) ? v : null)
  const rest = localityLine({ ...place, city: lacks(place.city), state: lacks(place.state), postal_code: lacks(place.postal_code) })
  return [line, rest].filter(Boolean).join(', ')
}

/** The town's line on a staff card: India keeps "City, State PIN", every other country its own order. `home` is the store's country. */
export function townLine(a: AddressLines, home = 'IN'): string {
  const at = { ...a, country_code: a.country_code || (a.country ? null : home) }
  return addressCountry(at) === 'IN' ? `${a.city ?? ''}, ${a.state ?? ''} ${a.postal_code ?? ''}` : localityLine(at)
}

/** The country's name in the reader's language; in English the address's own text when it names that country. `home` is the
 *  country of an address that gives none. */
export const countryLine = (a: AddressLines, locale: string, home = 'IN'): string => countryNameIn(locale, addressCountryCode(a, home), a.country)

/** A whole address on one line for the staff of a store abroad (`home`): "Musterweg 3, 20095 Hamburg", with the country's
 *  name when it is another one. */
export function addressInOneLine(a: AddressLines & { line1?: string | null; line2?: string | null }, home: string, locale: string = DEFAULT_LOCALE): string {
  const at = { ...a, country_code: a.country_code || (a.country ? null : home) }
  return [a.line1, a.line2, localityLine(at), addressCountry(at) === home ? null : countryLine(at, locale)].filter(Boolean).join(', ')
}

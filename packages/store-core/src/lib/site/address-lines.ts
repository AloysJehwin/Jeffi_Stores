import { addressCountryCode, addressFormat, countryNameFor } from '@/lib/shared/address-formats'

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

/** The town's line on a staff card: India keeps "City, State PIN", every other country its own order. `home` is the store's country. */
export function townLine(a: AddressLines, home = 'IN'): string {
  const at = { ...a, country_code: a.country_code || (a.country ? null : home) }
  return addressCountry(at) === 'IN' ? `${a.city ?? ''}, ${a.state ?? ''} ${a.postal_code ?? ''}` : localityLine(at)
}

/** The country's name: the address's own text when it names that country, else the English name. */
export const countryLine = (a: AddressLines): string => countryNameFor(addressCountryCode(a), a.country)

/** A whole address on one line for the staff of a store abroad (`home`): "Musterweg 3, 20095 Hamburg", with the country's
 *  name when it is another one. */
export function addressInOneLine(a: AddressLines & { line1?: string | null; line2?: string | null }, home: string): string {
  const at = { ...a, country_code: a.country_code || (a.country ? null : home) }
  return [a.line1, a.line2, localityLine(at), addressCountry(at) === home ? null : countryLine(at)].filter(Boolean).join(', ')
}

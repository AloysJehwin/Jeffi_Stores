import { countryInfo } from '@jeffi/i18n'

// Addresses outside India as their own post writes them: the town line in the country's order, then the country.
// The postcode-first set mirrors store-core's address formats (lib/shared/address-formats.ts).
const POSTCODE_FIRST = new Set('AT BE BG CH CY CZ DE DK EE ES FI FR GR HR HU IT LT LU LV MY NL NO PL PT RO SE SI SK'.split(' '))

/** '10115 Berlin', 'Austin, TX 78701', 'Singapore 018956'. */
export function localityLine(country: string, city?: string | null, region?: string | null, postcode?: string | null): string {
  const clean = (s?: string | null) => (s ?? '').trim()
  const [c, r, p] = [clean(city), clean(region), clean(postcode)]
  if (POSTCODE_FIRST.has(country)) return [[p, c].filter(Boolean).join(' '), r].filter(Boolean).join(', ')
  return r ? [c, [r, p].filter(Boolean).join(' ')].filter(Boolean).join(', ') : [c, p].filter(Boolean).join(' ')
}

/** English name of an ISO country code; the code itself when unknown. */
export const countryName = (code: string) => countryInfo(code)?.english ?? code

// '10115', '00-950', '1012 AB', '111 22' before the town; '78701', 'SW1A 2AA', 'M5V 2T6' after it.
const POSTCODE_THEN_TOWN = /^((?:[A-Z]{1,2}-)?\d{2,5}(?:-\d{2,3})?(?: \d{2}| [A-Z]{2})?) (.+)$/
const TOWN_THEN_POSTCODE = /^(.+?) ((?=[A-Z\d-]*\d)[A-Z\d-]{2,8}(?: \d[A-Z\d]{2})?)$/
const REGION_AFTER_TOWN = new Set(['AU', 'CA', 'US'])

/** A business buyer's one-line address outside India, as their sign-up joined it in the store's country
 *  ('Musterstr. 1, 2. OG, 10115 Berlin, Germany'), in a document's columns. */
export function splitAddress(raw: string | null | undefined, country: string) {
  const parts = (raw ?? '').split(',').map(s => s.trim()).filter(Boolean)
  if (parts.length > 1 && parts[parts.length - 1].toLowerCase() === countryName(country).toLowerCase()) parts.pop()
  const line = parts.length > 1 ? parts.pop()! : ''
  const first = POSTCODE_FIRST.has(country)
  const m = (first ? POSTCODE_THEN_TOWN : TOWN_THEN_POSTCODE).exec(line)
  const [pincode, place] = m ? (first ? [m[1], m[2]] : [m[2], m[1]]) : [null, line]
  // 'Austin, Texas 78701': the last part is the region, the town stands before it.
  const town = REGION_AFTER_TOWN.has(country) && parts.length > 1 ? parts.pop()! : null
  return { addr1: parts[0] ?? '', addr2: parts.slice(1).join(', ') || null, city: town ?? place, state: town ? place : '', pincode }
}

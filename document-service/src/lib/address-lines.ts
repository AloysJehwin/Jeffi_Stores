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

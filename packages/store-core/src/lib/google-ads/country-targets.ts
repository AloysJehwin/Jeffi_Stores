import { countryInfo } from '@jeffi/i18n'

// Google's location id for a whole country is 2000 plus its ISO 3166-1 numeric code (geoTargetConstants/2356 is India).
// The countries a store is likeliest to sell in; any other the admin picks by name in the wizard. Client-safe.

const ISO_NUMERIC = new Map<string, number>(
  Object.entries({
    AE: 784, AT: 40, AU: 36, BD: 50, BE: 56, BG: 100, BH: 48, BR: 76, CA: 124, CH: 756, CY: 196, CZ: 203,
    DE: 276, DK: 208, EE: 233, ES: 724, FI: 246, FR: 250, GB: 826, GR: 300, HK: 344, HR: 191, HU: 348, ID: 360,
    IE: 372, IL: 376, IN: 356, IT: 380, JP: 392, KE: 404, KR: 410, KW: 414, LK: 144, LT: 440, LU: 442, LV: 428,
    MT: 470, MX: 484, MY: 458, NG: 566, NL: 528, NO: 578, NP: 524, NZ: 554, OM: 512, PH: 608, PL: 616, PT: 620,
    QA: 634, RO: 642, SA: 682, SE: 752, SG: 702, SI: 705, SK: 703, TH: 764, TR: 792, US: 840, VN: 704, ZA: 710,
  })
)

export interface CountryTarget {
  id: string
  name: string
}

/** The whole-country location for an ISO code, or null for a country outside the table. */
export function countryTarget(country: string | null | undefined): CountryTarget | null {
  const code = typeof country === 'string' ? country.trim().toUpperCase() : ''
  const iso = ISO_NUMERIC.get(code)
  const info = countryInfo(code)
  return iso && info ? { id: `geoTargetConstants/${2000 + iso}`, name: info.english } : null
}

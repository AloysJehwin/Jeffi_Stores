import { countryInfo, currencySymbol, INDIA_REGION, type StoreRegion } from '@jeffi/i18n'

/** Where the store sells, for AI prompts. Prompts keep India's own wording word for word and name any other country. */
export interface PromptLocale {
  isIndia: boolean
  /** The country's English name: "India", "Germany". */
  country: string
  /** The store's currency code and sign: "INR" and "₹", "EUR" and "€". */
  currency: string
  sign: string
  timeZone: string
  /** The English its copy is written in: "Indian English", "British English", else plain "English". */
  english: string
}

const ENGLISH: Record<string, string> = {
  IN: 'Indian English', GB: 'British English', IE: 'British English', US: 'American English',
  AU: 'Australian English', CA: 'Canadian English', NZ: 'New Zealand English',
}

/** The prompt locale of a region, for callers that already hold it. */
export function promptLocale(region: Pick<StoreRegion, 'country' | 'currency' | 'timeZone' | 'isIndia'>): PromptLocale {
  return {
    isIndia: region.isIndia,
    country: countryInfo(region.country)?.english ?? region.country,
    currency: region.currency,
    sign: currencySymbol(region.currency),
    timeZone: region.timeZone,
    english: ENGLISH[region.country] ?? 'English',
  }
}

/** A country's prompt locale from its code alone (its usual currency, its first zone); India for an unknown code. */
export function countryLocale(code?: string | null): PromptLocale {
  const info = countryInfo(code)
  if (!info || info.code === INDIA_REGION.country) return promptLocale(INDIA_REGION)
  return promptLocale({ country: info.code, currency: info.currency, timeZone: info.timeZones[0], isIndia: false })
}

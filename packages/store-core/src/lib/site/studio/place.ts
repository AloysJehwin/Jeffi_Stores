import { countryInfo, INDIA_REGION } from '@jeffi/i18n'
import { countryLocale, type PromptLocale } from '@/lib/ai/prompt-locale'

// Where the store or business a studio site is for sells, as its prompts say it. India's own words stay as they were.

/** The place of a brief or of answers: India when they name no country. */
export const placeOf = (b?: { country?: string } | null): PromptLocale => countryLocale(b?.country)

/** "a new Indian online store's website", or "the website of a new online store in Germany". */
export const newStoreSite = (p: PromptLocale) => (p.isIndia ? "a new Indian online store's website" : `the website of a new online store in ${p.country}`)

/** "an Indian business", or "a business in Germany". */
export const aBusiness = (p: PromptLocale) => (p.isIndia ? 'an Indian business' : `a business in ${p.country}`)

/** One page of a store's or a business's site, planned again. */
export function onePage(p: PromptLocale, showcase: boolean): string {
  if (p.isIndia) return showcase ? "the one page of an Indian business's website" : "one page of an Indian online store's website"
  return showcase ? `the one page of the website of a business in ${p.country}` : `one page of the website of an online store in ${p.country}`
}

// Currencies worth about a hundred rupees, where price tiers drop two zeros.
const MAJOR = new Set(['EUR', 'USD', 'GBP', 'CHF', 'CAD', 'AUD', 'NZD', 'SGD'])
export const majorCurrency = (currency: string) => MAJOR.has(currency)

/** A country code, kept only for a country outside India (India is the unset default). */
export function abroadCountry(v: unknown): string | undefined {
  const code = typeof v === 'string' ? v.trim().toUpperCase() : ''
  return code !== INDIA_REGION.country && countryInfo(code) ? code : undefined
}

/** The brief with the store's own country when it names none (Site Builder runs inside the store). */
export function withCountry<T extends { country?: string }>(b: T, country: string): T {
  const abroad = b.country || abroadCountry(country)
  return abroad && abroad !== b.country ? { ...b, country: abroad } : b
}

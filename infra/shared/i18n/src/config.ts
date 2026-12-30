// The one list of supported languages. Adding one: an entry here and its catalogs in messages/<code>/.
export type Direction = 'ltr' | 'rtl'

/** live: offered everywhere and indexed. beta: offered where a store enables it, never indexed. hidden: offered nowhere. */
export type LocaleStatus = 'live' | 'beta' | 'hidden'

export type LocaleInfo = {
  /** Name in its own script, shown in the language switcher. */
  label: string
  english: string
  /** Right after `english`: infra/scripts/lib/i18n-catalogs.mjs reads each entry as one line. */
  status: LocaleStatus
  dir: Direction
  /** Tag handed to Intl for words (dates, relative time, lists). Latin digits everywhere. */
  intl: string
}

export const LOCALE_INFO = {
  en: { label: 'English', english: 'English', status: 'live', dir: 'ltr', intl: 'en-IN' },
  hi: { label: 'हिन्दी', english: 'Hindi', status: 'live', dir: 'ltr', intl: 'hi-IN-u-nu-latn' },
  ta: { label: 'தமிழ்', english: 'Tamil', status: 'live', dir: 'ltr', intl: 'ta-IN-u-nu-latn' },
  te: { label: 'తెలుగు', english: 'Telugu', status: 'live', dir: 'ltr', intl: 'te-IN-u-nu-latn' },
  kn: { label: 'ಕನ್ನಡ', english: 'Kannada', status: 'live', dir: 'ltr', intl: 'kn-IN-u-nu-latn' },
  ml: { label: 'മലയാളം', english: 'Malayalam', status: 'live', dir: 'ltr', intl: 'ml-IN-u-nu-latn' },
  mr: { label: 'मराठी', english: 'Marathi', status: 'live', dir: 'ltr', intl: 'mr-IN-u-nu-latn' },
  bn: { label: 'বাংলা', english: 'Bengali', status: 'live', dir: 'ltr', intl: 'bn-IN-u-nu-latn' },
  gu: { label: 'ગુજરાતી', english: 'Gujarati', status: 'live', dir: 'ltr', intl: 'gu-IN-u-nu-latn' },
  es: { label: 'Español', english: 'Spanish', status: 'beta', dir: 'ltr', intl: 'es-ES' },
  pt: { label: 'Português (Brasil)', english: 'Portuguese (Brazil)', status: 'beta', dir: 'ltr', intl: 'pt-BR' },
  fr: { label: 'Français', english: 'French', status: 'beta', dir: 'ltr', intl: 'fr-FR' },
  de: { label: 'Deutsch', english: 'German', status: 'beta', dir: 'ltr', intl: 'de-DE' },
  id: { label: 'Bahasa Indonesia', english: 'Indonesian', status: 'beta', dir: 'ltr', intl: 'id-ID' },
  // Gregorian calendar and Latin digits: plain 'ar' with a Gulf region would pick another calendar.
  ar: { label: 'العربية', english: 'Arabic', status: 'beta', dir: 'rtl', intl: 'ar-u-ca-gregory-nu-latn' },
} as const satisfies Record<string, LocaleInfo>

export type Locale = keyof typeof LOCALE_INFO

export const LOCALES = Object.keys(LOCALE_INFO) as Locale[]
export const DEFAULT_LOCALE: Locale = 'en'

/** The visitor's own choice. Not HttpOnly: only a language code. */
export const LOCALE_COOKIE = 'jeffi_locale'
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365
/** Set by the middleware from a storefront URL prefix. A client's own value is always dropped. */
export const LOCALE_HEADER = 'x-jeffi-locale'
/** The storefront path without its prefix, for hreflang links. Set by the middleware only. */
export const PATH_HEADER = 'x-jeffi-path'

export const TIME_ZONE = 'Asia/Kolkata'
export const DEFAULT_CURRENCY = 'INR'

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(LOCALE_INFO, value)
}

export function asLocale(value: unknown, fallback: Locale = DEFAULT_LOCALE): Locale {
  return isLocale(value) ? value : fallback
}

export function localeDir(locale: string): Direction {
  return LOCALE_INFO[asLocale(locale)].dir
}

export function intlTag(locale: string, country?: string | null): string {
  const language = asLocale(locale)
  return language === DEFAULT_LOCALE && country && country !== 'IN' ? englishOf(country) : LOCALE_INFO[language].intl
}

// Countries on am and pm that Intl has no English for (CLDR).
const AM_PM = new Set('AL BD BH BN BT DZ EG EH ET GR IQ JO KH KP KR KW LB LY MR OM PS PY QA SA SO SY TD TN TW YE'.split(' '))
const english = new Map<string, string>()

/** English as a country outside India writes it: 24 hours in Germany, the month first in the US. Where Intl has none it is
 *  Britain's, or Australia's in a country on am and pm. */
function englishOf(country: string): string {
  let tag = english.get(country)
  if (!tag) {
    const own = `en-${country}`
    tag = AM_PM.has(country) ? 'en-AU' : 'en-GB'
    // English of its own since CLDR 48 only: a server and an older browser would write two dates.
    if (country !== 'JP') try {
      if (new Intl.DateTimeFormat(own).resolvedOptions().locale === own) tag = own
    } catch {
      // Not a country code: British.
    }
    english.set(country, tag)
  }
  return tag
}

/** A code's readiness; null when it is not a supported code. */
export function localeStatus(locale: unknown): LocaleStatus | null {
  // Read through the wide type: a literal type would narrow each entry to its own state.
  return isLocale(locale) ? (LOCALE_INFO as Record<Locale, LocaleInfo>)[locale].status : null
}

/** Whether a code is on offer: a live one, or a beta one where a store has enabled it. Never a hidden one. */
export function isOffered(locale: unknown, { beta = false }: { beta?: boolean } = {}): boolean {
  const status = localeStatus(locale)
  return status === 'live' || (beta && status === 'beta')
}

/** The codes on offer in LOCALE_INFO order: the live ones, and the beta ones too with `beta`. */
export function offeredLocales({ beta = false }: { beta?: boolean } = {}): Locale[] {
  return LOCALES.filter(locale => isOffered(locale, { beta }))
}

/** A language translated from India's English (its Intl tag is in India). English is everyone's. */
export function isIndianLocale(locale: Locale): boolean {
  return locale !== DEFAULT_LOCALE && /-IN(?:-|$)/.test(LOCALE_INFO[locale].intl)
}

// A country's own languages, first among a store abroad's choices.
const COUNTRY_LOCALES: Partial<Record<string, readonly Locale[]>> = {
  ...Object.fromEntries(['ES', 'MX', 'AR', 'CO', 'CL', 'PE', 'VE', 'EC', 'GT', 'CU', 'BO', 'DO', 'HN', 'PY', 'SV', 'NI', 'CR', 'PA', 'UY', 'PR', 'GQ'].map(c => [c, ['es']])),
  ...Object.fromEntries(['BR', 'PT', 'AO', 'MZ', 'CV'].map(c => [c, ['pt']])),
  ...Object.fromEntries(['FR', 'MC', 'SN', 'CI', 'CM', 'MG', 'ML', 'BF', 'NE', 'TG', 'BJ', 'GA', 'CD', 'CG', 'HT'].map(c => [c, ['fr']])),
  ...Object.fromEntries(['DE', 'AT', 'LI'].map(c => [c, ['de']])),
  ...Object.fromEntries(['AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'EG', 'JO', 'LB', 'MA', 'DZ', 'TN', 'IQ', 'LY', 'SD', 'YE', 'PS', 'SY', 'MR'].map(c => [c, ['ar']])),
  ID: ['id'],
  BE: ['fr', 'de'],
  LU: ['fr', 'de'],
  CH: ['de', 'fr'],
  CA: ['fr'],
}

/**
 * The languages a store may offer, in the order its owner sees them. An Indian store (or one with no country yet):
 * English and India's languages, as always. A store abroad: English, its country's own, then the rest from outside
 * India. Live ones always; beta ones unless `beta` is false. Nothing here switches a language on.
 */
export function storeLocaleChoices(country?: string | null, { beta = true }: { beta?: boolean } = {}): Locale[] {
  const offered = offeredLocales({ beta })
  const code = (country ?? '').trim().toUpperCase()
  if (!code || code === 'IN') return offered.filter(l => l === DEFAULT_LOCALE || isIndianLocale(l))
  const own = (COUNTRY_LOCALES[code] ?? []).filter(l => offered.includes(l))
  const world = offered.filter(l => l !== DEFAULT_LOCALE && !isIndianLocale(l) && !own.includes(l))
  return [...(offered.includes(DEFAULT_LOCALE) ? [DEFAULT_LOCALE] : []), ...own, ...world]
}

/**
 * The languages a store's own people read their pages in: staff, business buyers, the owner. An Indian store (or one
 * with no country yet): the live ones, as always. A store abroad: its choices, beta ones too, then the live ones left:
 * India's are spoken there as well.
 */
export function staffLocaleChoices(country?: string | null): Locale[] {
  const live = offeredLocales()
  const code = (country ?? '').trim().toUpperCase()
  return !code || code === 'IN' ? live : [...new Set([...storeLocaleChoices(code), ...live])]
}

// The one list of supported languages. Adding one: an entry here and its catalogs in messages/<code>/.
export type Direction = 'ltr' | 'rtl'

export type LocaleInfo = {
  /** Name in its own script, shown in the language switcher. */
  label: string
  english: string
  dir: Direction
  /** Tag handed to Intl for words (dates, relative time, lists). Latin digits everywhere. */
  intl: string
}

export const LOCALE_INFO = {
  en: { label: 'English', english: 'English', dir: 'ltr', intl: 'en-IN' },
  hi: { label: 'हिन्दी', english: 'Hindi', dir: 'ltr', intl: 'hi-IN-u-nu-latn' },
  ta: { label: 'தமிழ்', english: 'Tamil', dir: 'ltr', intl: 'ta-IN-u-nu-latn' },
  te: { label: 'తెలుగు', english: 'Telugu', dir: 'ltr', intl: 'te-IN-u-nu-latn' },
  kn: { label: 'ಕನ್ನಡ', english: 'Kannada', dir: 'ltr', intl: 'kn-IN-u-nu-latn' },
  ml: { label: 'മലയാളം', english: 'Malayalam', dir: 'ltr', intl: 'ml-IN-u-nu-latn' },
  mr: { label: 'मराठी', english: 'Marathi', dir: 'ltr', intl: 'mr-IN-u-nu-latn' },
  bn: { label: 'বাংলা', english: 'Bengali', dir: 'ltr', intl: 'bn-IN-u-nu-latn' },
  gu: { label: 'ગુજરાતી', english: 'Gujarati', dir: 'ltr', intl: 'gu-IN-u-nu-latn' },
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

export function intlTag(locale: string): string {
  return LOCALE_INFO[asLocale(locale)].intl
}

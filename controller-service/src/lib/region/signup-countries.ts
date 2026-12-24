// Which countries may sign up for a store, and on what terms. The lists are data: they change as markets open.
// The wizard imports this file, so it reads only @jeffi/i18n (client-safe), never the store-core region module.
import { COUNTRIES, countryInfo, isSupportedStoreCurrency } from '@jeffi/i18n'

/** Sign-up here is always open: the home market. */
export const HOME_COUNTRY = 'IN'

/** A whole number from another country. Sign-in and account codes reach the home country's numbers only for now (D11). */
export function foreignNumber(raw: unknown): boolean {
  const v = String(raw ?? '').replace(/[\s().-]/g, '').replace(/^00/, '+')
  return /^\+\d{8,15}$/.test(v) && !v.startsWith(`+${countryInfo(HOME_COUNTRY)?.callingCode ?? ''}`)
}

/** Open once international sign-ups are switched on (the pilot list); every other country joins the waitlist. */
export const SIGNUP_ALLOWLIST: readonly string[] = ['IN', 'US', 'GB', 'CA', 'AU', 'NZ', 'IE', 'DE', 'FR', 'NL', 'ES', 'IT', 'AE', 'SG', 'MY']

/** Never offered, whatever the switch says: countries under comprehensive sanctions. */
export const SIGNUP_BLOCKLIST: readonly string[] = ['CU', 'IR', 'KP', 'SY', 'RU', 'BY']

export type SignupAccess = 'open' | 'waitlist' | 'blocked'

export const normalCountry = (code: string | null | undefined): string => (code ?? '').trim().toUpperCase()

export function signupAccess(country: string | null | undefined, intlOpen: boolean): SignupAccess {
  const code = normalCountry(country)
  if (!countryInfo(code) || SIGNUP_BLOCKLIST.includes(code)) return 'blocked'
  if (code === HOME_COUNTRY) return 'open'
  return intlOpen && SIGNUP_ALLOWLIST.includes(code) ? 'open' : 'waitlist'
}

/** Every country the picker offers besides the home one (blocked ones left out); callers sort by display name. */
export function signupCountryCodes(): string[] {
  return Object.keys(COUNTRIES).filter(c => c !== HOME_COUNTRY && !SIGNUP_BLOCKLIST.includes(c))
}

/** The currency a store in this country starts with, or null when the platform can't sell in it (the owner picks). */
export function signupCurrency(country: string): string | null {
  const cur = countryInfo(normalCountry(country))?.currency
  return cur && isSupportedStoreCurrency(cur) ? cur : null
}

/** The country's zones; the wizard asks for one only when there are several. */
export const signupTimeZones = (country: string): string[] => countryInfo(normalCountry(country))?.timeZones ?? []

/** A zone to start with: the visitor's own when the country has it, else the country's first. */
export function signupTimeZone(country: string, browserZone?: string | null): string | null {
  const zones = signupTimeZones(country)
  return browserZone && zones.includes(browserZone) ? browserZone : zones[0] ?? null
}

/** What the wizard keeps in the draft under data.region. */
export interface SignupRegionDraft {
  country: string
  currency?: string
  timeZone?: string
  /** Set by the draft route when the country can't sign up yet; email is where we write when it opens. */
  waitlist?: boolean
  email?: string
}

/** A draft's region, or null when it has none or names no country we know. */
export function draftRegion(v: unknown): SignupRegionDraft | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const country = normalCountry(typeof r.country === 'string' ? r.country : '')
  if (!countryInfo(country)) return null
  const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x.trim() : undefined)
  const currency = str(r.currency)?.toUpperCase()
  return {
    country,
    ...(currency ? { currency } : {}),
    ...(str(r.timeZone) ? { timeZone: str(r.timeZone) } : {}),
    ...(r.waitlist === true ? { waitlist: true } : {}),
    ...(str(r.email) ? { email: str(r.email) } : {}),
  }
}

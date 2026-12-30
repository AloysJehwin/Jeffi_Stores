// The language of the page a shopper is on, kept on an account that never chose one: mails, messages and papers follow
// users.preferred_locale. The store's first language is never written: an account with none gets it anyway.
import 'server-only'
import { LOCALE_COOKIE, LOCALE_HEADER, isLocale, matchLocale, parseAcceptLanguage, type Locale } from '@jeffi/i18n'
import { query } from '@/lib/shared/db'
import { isBusinessHost } from '@/lib/shared/business-path'
import { getAppLocales } from './app-locales'
import { getStoreLocales } from './store-locales'

type PageRequest = { headers: Headers; cookies?: { get(name: string): { value: string } | undefined } }

const fromPortal = ({ headers: h }: PageRequest) =>
  h.get('x-auth-portal') === 'business' || isBusinessHost(h.get('x-forwarded-host') ?? h.get('host') ?? '')

/** What they picked on this device, else the language of the page that called; null when it is the store's first one.
 *  `portal`: a page of the business portal names no language in its address, it follows the cookie, else the browser's
 *  first language where the portal has it. */
export async function pageLocale(request: PageRequest, portal = fromPortal(request)): Promise<Locale | null> {
  let locale = request.headers.get(LOCALE_HEADER)
  if (!locale && portal) {
    const wanted = request.cookies?.get(LOCALE_COOKIE)?.value ?? parseAcceptLanguage(request.headers.get('accept-language'))[0]
    locale = matchLocale(wanted, await getAppLocales('business'))
  }
  return isLocale(locale) && locale !== (await getStoreLocales()).defaultLocale ? locale : null
}

/** For an INSERT INTO users whose next parameter is `n`. Empty for the store's first language: that INSERT stays as it was. */
export function localeFragments(locale: Locale | null, n: number): { column: string; value: string; params: string[] } {
  return locale ? { column: ', preferred_locale', value: `, $${n}`, params: [locale] } : { column: '', value: '', params: [] }
}

/** Awaited before the first mail about an order. A language they chose stays; a failure never stops the caller. */
export async function keepPageLocale(userId: string, request: PageRequest): Promise<void> {
  try {
    const locale = await pageLocale(request)
    if (locale) await query(`UPDATE users SET preferred_locale = $2 WHERE id = $1 AND preferred_locale IS NULL`, [userId, locale])
  } catch (error) {
    console.error('[i18n] could not keep the language of the page', error)
  }
}

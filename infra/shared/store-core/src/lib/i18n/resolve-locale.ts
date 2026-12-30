// The language a request is served in.
import { cookies, headers } from 'next/headers'
import { LOCALE_COOKIE, LOCALE_HEADER, isLocale, negotiateLocale, type Locale } from '@jeffi/i18n'
import { getAppLocales } from './app-locales'
import { currentPrincipal } from './principal'
import { getPreferredLocale } from './preference'
import { getStoreLocales } from './store-locales'
import type { IntlApp } from './surfaces'

export async function resolveRequestLocale(app: IntlApp): Promise<Locale> {
  // Read first and outside any catch: Next marks the route dynamic by throwing from here during a build.
  const h = await headers()
  // Storefront pages follow the URL (the middleware forwards its prefix); no prefix is the store's default.
  if (app === 'storefront') {
    const forwarded = h.get(LOCALE_HEADER)
    return isLocale(forwarded) ? forwarded : (await getStoreLocales()).defaultLocale
  }
  const cookie = (await cookies()).get(LOCALE_COOKIE)?.value
  const principal = await currentPrincipal(app)
  const [user, enabled] = await Promise.all([principal ? getPreferredLocale(principal) : null, getAppLocales(app, principal)])
  return negotiateLocale({ user, cookie, acceptLanguage: h.get('accept-language'), enabled })
}

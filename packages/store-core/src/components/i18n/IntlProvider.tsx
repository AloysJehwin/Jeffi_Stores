import type { ReactNode } from 'react'
import { getLocale, getMessages, getTimeZone } from 'next-intl/server'
import { DEFAULT_LOCALE, asLocale, offeredLocales, pickNamespaces, type Messages } from '@jeffi/i18n'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { SURFACES, intlApp } from '@/lib/i18n/surfaces'
import { LocaleRoutingProvider, type LocaleRoutingValue } from './LocaleRouting'
import StableIntlClientProvider from './StableIntlClientProvider'

// Sends the app's own namespaces to the browser, plus any named. A nested provider replaces its parent's
// messages, so a segment layout uses this too: <IntlProvider namespaces={['checkout']}>.
export default async function IntlProvider({ children, namespaces = [] }: { children: ReactNode; namespaces?: string[] }) {
  const app = intlApp()
  // The zone is the request config's: the store's in the store apps (lib/i18n/request-config), India's on the platform.
  const [locale, messages, timeZone] = await Promise.all([getLocale(), getMessages(), getTimeZone()])
  // The storefront offers the store's languages in prefixed URLs; the other apps every live language (a beta one is a
  // store's choice).
  const offer: Pick<LocaleRoutingValue, 'defaultLocale' | 'enabled' | 'prefixed'> =
    app === 'storefront'
      ? { ...(await getStoreLocales()), prefixed: true }
      : { defaultLocale: DEFAULT_LOCALE, enabled: offeredLocales(), prefixed: false }
  return (
    <StableIntlClientProvider
      locale={locale}
      timeZone={timeZone}
      messages={pickNamespaces(messages as Messages, [...SURFACES[app].client, ...namespaces])}
    >
      <LocaleRoutingProvider value={{ locale: asLocale(locale), ...offer }}>{children}</LocaleRoutingProvider>
    </StableIntlClientProvider>
  )
}

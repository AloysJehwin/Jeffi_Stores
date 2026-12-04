import type { ReactNode } from 'react'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale, getMessages } from 'next-intl/server'
import { DEFAULT_LOCALE, LOCALES, TIME_ZONE, asLocale, pickNamespaces, type Messages } from '@jeffi/i18n'
import { getStoreLocales } from '@/lib/i18n/store-locales'
import { SURFACES, intlApp } from '@/lib/i18n/surfaces'
import { LocaleRoutingProvider, type LocaleRoutingValue } from './LocaleRouting'

// Sends the app's own namespaces to the browser, plus any named. A nested provider replaces its parent's
// messages, so a segment layout uses this too: <IntlProvider namespaces={['checkout']}>.
export default async function IntlProvider({ children, namespaces = [] }: { children: ReactNode; namespaces?: string[] }) {
  const app = intlApp()
  const [locale, messages] = await Promise.all([getLocale(), getMessages()])
  // The storefront offers the store's languages in prefixed URLs; staff pages offer every language.
  const offer: Pick<LocaleRoutingValue, 'defaultLocale' | 'enabled' | 'prefixed'> =
    app === 'storefront'
      ? { ...(await getStoreLocales()), prefixed: true }
      : { defaultLocale: DEFAULT_LOCALE, enabled: app === 'showcase' ? [DEFAULT_LOCALE] : LOCALES, prefixed: false }
  return (
    <NextIntlClientProvider
      locale={locale}
      timeZone={TIME_ZONE}
      messages={pickNamespaces(messages as Messages, [...SURFACES[app].client, ...namespaces])}
    >
      <LocaleRoutingProvider value={{ locale: asLocale(locale), ...offer }}>{children}</LocaleRoutingProvider>
    </NextIntlClientProvider>
  )
}

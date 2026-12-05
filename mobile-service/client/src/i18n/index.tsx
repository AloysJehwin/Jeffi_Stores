import './polyfills'
import { useMemo, type ReactNode } from 'react'
import { IntlProvider, useLocale } from 'use-intl'
import { createFormatters, onIntlError, TIME_ZONE, translatorFor, type Translate } from '@jeffi/i18n'
import { messagesFor } from './catalogs'
import { currentLocale, useLocaleStore } from './store'

export { currentLocale, deviceLocale, useLocaleStore } from './store'

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useLocaleStore(s => s.locale)
  return (
    <IntlProvider locale={locale} messages={messagesFor(locale)} timeZone={TIME_ZONE} onError={onIntlError}>
      {children}
    </IntlProvider>
  )
}

/** For code outside React (stores, lib, push). Call it when the words are needed, never at module level. */
export function getTranslations(namespace: string): Translate {
  const locale = currentLocale()
  return translatorFor(locale, messagesFor(locale), namespace)
}

export function useFormatters() {
  const locale = useLocale()
  return useMemo(() => createFormatters(locale), [locale])
}

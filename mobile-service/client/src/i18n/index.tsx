import './polyfills'
import { useMemo, type ReactNode } from 'react'
import { IntlProvider } from 'use-intl'
import { onIntlError, translatorFor, type Translate } from '@jeffi/i18n'
import { currentRegion, useStoreRegion } from '../stores/regionStore'
import { messagesFor } from './catalogs'
import { currentLocale, useLocaleStore } from './store'
import { joinsLetters } from '../lib/rtl'
import { JoinedScript } from '../ui/Text'

export { currentLocale, deviceLocale, useLocaleStore } from './store'

export function I18nProvider({ children }: { children: ReactNode }) {
  const locale = useLocaleStore(s => s.locale)
  // The store's region arrives with its config: a store abroad switches to the neutral wording then.
  const { timeZone, currency, isIndia } = useStoreRegion()
  // Amounts read the region outside React (lib/format): a new value here re-renders every screen when it changes.
  const formats = useMemo(() => ({ number: { money: { style: 'currency' as const, currency } } }), [currency])
  return (
    <IntlProvider locale={locale} messages={messagesFor(locale, !isIndia)} timeZone={timeZone} formats={formats} onError={onIntlError}>
      <JoinedScript.Provider value={joinsLetters(locale)}>{children}</JoinedScript.Provider>
    </IntlProvider>
  )
}

/** For code outside React (stores, lib, push). Call it when the words are needed, never at module level. */
export function getTranslations(namespace: string): Translate {
  const locale = currentLocale()
  return translatorFor(locale, messagesFor(locale, !currentRegion().isIndia), namespace)
}

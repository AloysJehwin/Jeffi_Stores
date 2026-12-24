// next-intl's per-request config. Each app's src/i18n/request.ts is `export default requestConfig('<app>')`.
import { getRequestConfig } from 'next-intl/server'
import { onIntlError } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { resolveRequestLocale } from './resolve-locale'
import { getAppRegion } from './store-formatters'
import { SURFACES, type IntlApp } from './surfaces'

export function requestConfig(app: IntlApp) {
  return getRequestConfig(async () => {
    const [locale, region] = await Promise.all([resolveRequestLocale(app), getAppRegion(app)])
    // A store abroad reads the neutral overlay; India and the platform apps read the catalogs as they are.
    const messages = await loadMessages(locale, SURFACES[app].namespaces, region)
    return {
      locale,
      messages,
      // The store's zone in the store apps, India's on the platform; IntlProvider hands the same one to the browser.
      timeZone: region.timeZone,
      onError: onIntlError,
    }
  })
}

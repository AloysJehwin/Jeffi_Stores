// next-intl's per-request config. Each app's src/i18n/request.ts is `export default requestConfig('<app>')`.
import { getRequestConfig } from 'next-intl/server'
import { TIME_ZONE, onIntlError } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { resolveRequestLocale } from './resolve-locale'
import { SURFACES, type IntlApp } from './surfaces'

export function requestConfig(app: IntlApp) {
  return getRequestConfig(async () => {
    const locale = await resolveRequestLocale(app)
    return {
      locale,
      messages: await loadMessages(locale, SURFACES[app].namespaces),
      timeZone: TIME_ZONE,
      onError: onIntlError,
    }
  })
}

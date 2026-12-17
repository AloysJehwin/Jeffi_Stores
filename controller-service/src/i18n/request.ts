import { headers } from 'next/headers'
import { getRequestConfig } from 'next-intl/server'
import { LOCALE_HEADER, TIME_ZONE, isLocale, onIntlError } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { resolveRequestLocale } from '@/lib/i18n/resolve-locale'
import { SURFACES } from '@/lib/i18n/surfaces'

// The ecom marketing pages follow the URL: the middleware forwards the prefix (English with none) and drops any
// client-sent value, so it is only ever present there. Everything else keeps cookie, account and Accept-Language.
export default getRequestConfig(async () => {
  const forwarded = (await headers()).get(LOCALE_HEADER)
  const locale = isLocale(forwarded) ? forwarded : await resolveRequestLocale('controller')
  return {
    locale,
    messages: await loadMessages(locale, SURFACES.controller.namespaces),
    timeZone: TIME_ZONE,
    onError: onIntlError,
  }
})

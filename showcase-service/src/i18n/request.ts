import { headers } from 'next/headers'
import { getRequestConfig } from 'next-intl/server'
import { onIntlError } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { resolveRequestLocale } from '@/lib/i18n/resolve-locale'
import { getAppRegion } from '@/lib/i18n/store-formatters'
import { SURFACES } from '@/lib/i18n/surfaces'
import { pageLocale } from '@showcase/lib/multilingual'

// requestConfig('showcase') with one change: on a site's host the whole page (its parts, the enquiry form, the notes)
// speaks the language the page is shown in, never the visitor's browser's, so a page never mixes two. Off a site the
// visitor's own, as in every app.
export default getRequestConfig(async () => {
  // Read first and outside any catch: Next marks the route dynamic by throwing from here during a build.
  await headers()
  const [locale, region] = await Promise.all([pageLocale().then(l => l ?? resolveRequestLocale('showcase')), getAppRegion('showcase')])
  const messages = await loadMessages(locale, SURFACES.showcase.namespaces, region)
  return { locale, messages, timeZone: region.timeZone, onError: onIntlError }
})

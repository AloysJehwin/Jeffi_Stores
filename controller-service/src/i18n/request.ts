import { headers } from 'next/headers'
import { getRequestConfig } from 'next-intl/server'
import { LOCALE_HEADER, TIME_ZONE, isLocale, onIntlError } from '@jeffi/i18n'
import { loadMessages } from '@jeffi/i18n/load'
import { resolveRequestLocale } from '@/lib/i18n/resolve-locale'
import { SURFACES } from '@/lib/i18n/surfaces'

const STUDIO_PREVIEW = '/onboard/studio/preview/'
const STORE_PREVIEW = '/store-preview/'

/** A design preview reads the texts of the store it shows; the platform's own pages read India's. */
async function shownRegion(path: string | null) {
  if (path?.startsWith(STUDIO_PREVIEW)) return (await import('@controller/lib/region/draft-region')).studioSessionRegion(path.slice(STUDIO_PREVIEW.length).split('/')[0])
  if (path?.startsWith(STORE_PREVIEW)) return (await import('@controller/lib/store-preview/store')).previewStoreRegion(path.slice(STORE_PREVIEW.length).split('/')[0]).catch(() => null)
  return null
}

// The ecom marketing pages follow the URL: the middleware forwards the prefix (English with none) and drops any
// client-sent value, so it is only ever present there. Everything else keeps cookie, account and Accept-Language.
export default getRequestConfig(async () => {
  const h = await headers()
  const forwarded = h.get(LOCALE_HEADER)
  const locale = isLocale(forwarded) ? forwarded : await resolveRequestLocale('controller')
  return {
    locale,
    messages: await loadMessages(locale, SURFACES.controller.namespaces, await shownRegion(h.get('x-pathname'))),
    timeZone: TIME_ZONE,
    onError: onIntlError,
  }
})

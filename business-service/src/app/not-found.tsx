import { getTranslations } from 'next-intl/server'
import { getHost } from '@/lib/tenancy/get-host'
import { bp } from '@/lib/shared/business-path'

// Any address of the portal that is not a page, and every notFound(): said in the viewer's language, with the way home.
export default async function NotFound() {
  const [t, tn, host] = await Promise.all([getTranslations('storefront.notFound'), getTranslations('business.nav'), getHost()])
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 px-4 text-center">
      <h1 className="text-xl font-semibold text-foreground">{t('pageTitle')}</h1>
      <p className="text-sm text-foreground-muted">{t('pageBody')}</p>
      <a
        href={bp('/business', host)}
        className="mt-4 px-4 py-2 bg-accent-500 text-white rounded-lg text-sm font-medium hover:bg-accent-600 transition-colors max-md:inline-flex max-md:items-center max-md:min-h-control"
      >
        {tn('home')}
      </a>
    </div>
  )
}

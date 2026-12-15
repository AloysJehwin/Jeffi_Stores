import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { ecomAdsStatus } from '@controller/lib/marketing/google-ads/account'
import EcomGoogleAdsClient from './EcomGoogleAdsClient'

export const dynamic = 'force-dynamic'

// Marketing > Google Ads: ecom's own account (ecom.jeffistores.in), apart from Jeffi Stores' account in its admin.
export default async function Page() {
  const me = await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  const status = await ecomAdsStatus()
  const origin = ecomOrigin()
  return (
    <PageBody>
      <PageHeader title={t('googleAds.title')} description={t('googleAds.intro', { origin })} />
      <EcomGoogleAdsClient initialStatus={status} canWrite={hasControllerScope(me, 'marketing:write')} />
    </PageBody>
  )
}

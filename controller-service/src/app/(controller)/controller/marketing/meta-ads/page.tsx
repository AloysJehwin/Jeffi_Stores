import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { ecomMetaAdsStatus } from '@controller/lib/marketing/meta-ads/account'
import EcomMetaAdsClient from './EcomMetaAdsClient'

export const dynamic = 'force-dynamic'

// Marketing > Meta Ads: ecom's own ad account (ecom.jeffistores.in), apart from Jeffi Stores' account in its admin.
export default async function Page() {
  const me = await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  const status = await ecomMetaAdsStatus()
  return (
    <PageBody>
      <PageHeader title={t('metaAds.title')} description={t('metaAds.intro', { origin: ecomOrigin() })} />
      <EcomMetaAdsClient initialStatus={status} canWrite={hasControllerScope(me, 'marketing:write')} />
    </PageBody>
  )
}

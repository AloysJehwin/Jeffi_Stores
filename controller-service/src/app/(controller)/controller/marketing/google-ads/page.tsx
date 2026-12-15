import { controllerPageArea } from '@/lib/controller-auth/page'
import { hasControllerScope } from '@/lib/controller-auth/roles'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { ecomAdsStatus } from '@controller/lib/marketing/google-ads/account'
import EcomGoogleAdsClient from './EcomGoogleAdsClient'

export const dynamic = 'force-dynamic'

// Marketing > Google Ads: ecom's own account (ecom.jeffistores.in), apart from Jeffi Stores' account in its admin.
export default async function Page() {
  const me = await controllerPageArea('marketing')
  const status = await ecomAdsStatus()
  return <EcomGoogleAdsClient initialStatus={status} canWrite={hasControllerScope(me, 'marketing:write')} origin={ecomOrigin()} />
}

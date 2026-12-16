import GoogleAdsClient from './GoogleAdsClient'
import { adsTenantKey } from '@/lib/google-ads/credentials'
import { getAdsConnectionStatus } from '@/lib/google-ads/connection'
import { getAdsAccount } from '@/lib/google-ads/report'
import { getSiteControls } from '@/lib/catalog/site-controls'
import { resolveTenant } from '@/lib/tenancy/tenant-context'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function GoogleAdsPage() {
  const status = await getAdsConnectionStatus(await adsTenantKey())
  const account = await getAdsAccount()
  const [{ marketing: m }, tenant] = await Promise.all([getSiteControls(), resolveTenant().catch(() => null)])
  const googleTag = {
    initial: {
      google_tag_id: m.googleTagId,
      google_ads_conversion_id: m.googleAdsConversionId,
      google_ads_conversion_label: m.googleAdsConversionLabel,
      google_tag_manager_id: m.googleTagManagerId,
    },
    isTenant: tenant != null,
  }
  return (
    <GoogleAdsClient
      initialStatus={status}
      googleTag={googleTag}
      currency={account?.currency_code || 'INR'}
      hasData={!!account?.last_sync_at}
    />
  )
}

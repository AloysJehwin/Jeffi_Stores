import { getTranslations } from 'next-intl/server'
import MerchantConsole from './_components/MerchantConsole'
import { PrimarySlot } from '@/components/admin/kit/core'
import { PageHeader } from '@/components/admin/kit/layout'
import AdminIntegrationsPopup from '@/components/admin/AdminIntegrationsPopup'
import { credentialOwnerId } from '@/lib/integrations/owner'
import { listIntegrationCredentials } from '@/lib/tenant-registry'
import { storeOAuthInfo } from '@/lib/integrations/oauth'
import { merchantConfigured, getMerchantId } from '@/lib/merchant/client'

export const dynamic = 'force-dynamic'
export const revalidate = 0

export default async function MerchantPage() {
  const t = await getTranslations('admin.marketing')
  // Stores and the flagship connect through the same gear; the flagship's creds sit under the platform id.
  const owner = await credentialOwnerId()
  const integrations = await listIntegrationCredentials(owner)
  const connected = await merchantConfigured()
  const merchantId = connected ? await getMerchantId().catch(() => null) : null
  const gear = (
    <div data-tour="merchant.connect" className="md:order-first">
      <AdminIntegrationsPopup
        scope="merchant"
        integrations={integrations}
        socialAccounts={[]}
        oauth={{
          google_merchant: await storeOAuthInfo('google_merchant', owner),
          amazon_seller: await storeOAuthInfo('amazon_seller', owner),
        }}
      />
    </div>
  )

  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4">
      <PageHeader
        // i18n-ignore
        title="Google Merchant Center"
        description={connected ? t('merchant.page.account', { id: String(merchantId) }) : t('merchant.page.description')}
        // Until it is connected, that is what the page is for: the note names the gear, so phones show it beside "…".
        actions={connected ? gear : <PrimarySlot>{gear}</PrimarySlot>}
      />
      <MerchantConsole connected={connected} />
    </div>
  )
}

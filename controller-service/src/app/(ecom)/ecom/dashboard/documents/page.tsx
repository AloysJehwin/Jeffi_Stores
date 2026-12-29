import { getTranslations } from 'next-intl/server'
import { priceList } from '@jeffi/pricing'
import { loadMessagePricing } from '@/lib/billing/message-pricing'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { readTenantRegion } from '@controller/lib/region/tenant-region'
import { serviceStates } from '@controller/lib/ecom/service-states'
import { hasService, getKyc } from '@/lib/tenant-registry'
import { ownerWallet, shownBalance } from '@controller/lib/billing/wallet-currency'
import PageHeader from '../_components/PageHeader'
import ServiceNotOn from '../services/ServiceNotOn'
import DocumentsClient from './DocumentsClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('documents.title') }
}

export default async function DocumentsPage() {
  const { tenant } = await loadOwnerContext()
  const enabled = hasService(tenant, 'documents')
  const [kyc, wallet, india] = enabled
    ? await Promise.all([getKyc(tenant.id).catch(() => null), ownerWallet(tenant.id, 0).catch(() => null), readTenantRegion(tenant.id).then(r => r.isIndia, () => true)])
    : [null, null, true]
  // Bulk renders print the workspace's business details as the seller.
  const seller = kyc?.business_name ? {
    name: kyc.business_name,
    gstin: kyc.gst_number?.length === 15 ? kyc.gst_number : undefined,
    // A store abroad keeps its tax ID where an Indian one has its PAN.
    tax_id: india ? undefined : kyc.pan || undefined,
    address: kyc.business_address ?? undefined,
    phone: kyc.mobile ?? undefined,
  } : null
  if (enabled) {
    await loadMessagePricing()
    // Costs are checked against the rupees; the wallet is shown as the Wallet page shows it.
    return <DocumentsClient seller={seller} prices={priceList().documents} balance={wallet?.inr.balance ?? 0} wallet={wallet ? shownBalance(wallet) : undefined} />
  }
  const { documents } = await serviceStates(tenant)
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('documents.eyebrow')} title={t('documents.title')} description={t('documents.description')} />
      <ServiceNotOn service="documents" state={documents} />
    </>
  )
}

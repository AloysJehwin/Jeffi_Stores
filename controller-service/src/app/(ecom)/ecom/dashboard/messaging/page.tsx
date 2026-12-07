import { getTranslations } from 'next-intl/server'
import { priceList } from '@jeffi/pricing'
import { loadMessagePricing } from '@/lib/billing/message-pricing'
import { getTenantWallet } from '@/lib/payments/wallet'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { serviceStates } from '@controller/lib/ecom/service-states'
import { hasService } from '@/lib/tenant-registry'
import PageHeader from '../_components/PageHeader'
import ServiceNotOn from '../services/ServiceNotOn'
import MessagingClient from './MessagingClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('messaging.title') }
}

export default async function MessagingPage() {
  const { tenant } = await loadOwnerContext()
  if (hasService(tenant, 'messaging')) {
    const [wallet] = await Promise.all([getTenantWallet(tenant.id, 0).catch(() => null), loadMessagePricing()])
    return <MessagingClient prices={{ ...priceList().messages, media: priceList().media }} balance={Number(wallet?.balance ?? 0)} storeName={tenant.display_name} />
  }
  const { messaging } = await serviceStates(tenant)
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('messaging.eyebrow')} title={t('messaging.title')} description={t('messaging.description')} />
      <ServiceNotOn service="messaging" state={messaging} />
    </>
  )
}

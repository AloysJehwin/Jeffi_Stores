import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { requireStore } from '@controller/lib/ecom/require-store'
import { hasOwnDelhiveryToken } from '@/lib/integrations/resolve'
import PageHeader from '../_components/PageHeader'
import DeliveryAccount from '../DeliveryAccount'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('delivery.title') }
}

export default async function DeliveryPage() {
  const { tenant } = await loadOwnerContext()
  requireStore(tenant)
  const ownDelhivery = tenant.own_delhivery === true
  const tokenConnected = ownDelhivery ? await hasOwnDelhiveryToken(tenant.id) : false
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('delivery.eyebrow')} title={t('delivery.title')} description={t('delivery.description')} />
      <DeliveryAccount tenantId={tenant.id} ownDelhivery={ownDelhivery} tokenConnected={tokenConnected} />
    </>
  )
}

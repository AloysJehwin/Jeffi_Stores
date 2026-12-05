import { getTranslations } from 'next-intl/server'
import { priceList } from '@jeffi/pricing'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { serviceStates } from '@controller/lib/ecom/service-states'
import { loadKybView } from '@controller/lib/kyb/view'
import PageHeader from '../_components/PageHeader'
import ServicesClient from './ServicesClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('services.title') }
}

export default async function ServicesPage() {
  const { owner, tenant } = await loadOwnerContext()
  const [states, kyb] = await Promise.all([serviceStates(tenant), loadKybView(tenant, owner.id).catch(() => null)])
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('services.eyebrow')} title={t('services.title')} description={t('services.description', { reviewTime: t('shared.reviewTime') })} />
      <ServicesClient states={states} prices={priceList()} kyb={kyb && { services: kyb.services, items: kyb.items }} />
    </>
  )
}

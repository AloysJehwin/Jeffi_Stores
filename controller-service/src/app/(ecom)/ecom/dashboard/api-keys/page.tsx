import { getTranslations } from 'next-intl/server'
import { loadOwnerContext } from '@controller/lib/ecom/owner-context'
import { hasService } from '@/lib/tenant-registry'
import { serviceStates } from '@controller/lib/ecom/service-states'
import PageHeader from '../_components/PageHeader'
import ApiKeysClient from './ApiKeysClient'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const t = await getTranslations('controller.ecom')
  return { title: t('apiKeys.title') }
}

export default async function ApiKeysPage() {
  const { tenant } = await loadOwnerContext()
  const services = { messaging: hasService(tenant, 'messaging'), documents: hasService(tenant, 'documents') }
  const states = await serviceStates(tenant)
  const t = await getTranslations('controller.ecom')
  return (
    <>
      <PageHeader eyebrow={t('apiKeys.eyebrow')} title={t('apiKeys.title')} description={t('apiKeys.description')} />
      <ApiKeysClient services={services} approved={states.messaging.status === 'live' || states.documents.status === 'live'} docsUrl={process.env.NEXT_PUBLIC_PUBLIC_API_URL ?? 'https://public.jeffistores.in'} />
    </>
  )
}

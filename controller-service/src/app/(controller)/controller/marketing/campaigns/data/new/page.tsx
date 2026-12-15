import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import DatasetNewClient from '../../DatasetNewClient'

export const dynamic = 'force-dynamic'

export default async function NewDatasetPage() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  return (
    <PageBody>
      <PageHeader title={t('campaigns.dataNew.title')} description={t('campaigns.dataNew.description')} back={{ href: '/marketing/campaigns?tab=data', label: t('campaigns.tabs.data') }} />
      <DatasetNewClient />
    </PageBody>
  )
}

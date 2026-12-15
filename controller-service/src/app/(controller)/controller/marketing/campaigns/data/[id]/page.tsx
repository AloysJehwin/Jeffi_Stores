import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { UUID } from '@controller/lib/ecom-campaigns/api'
import { getDataset } from '@controller/lib/ecom-campaigns/datasets'
import DatasetClient from '../../DatasetClient'

export const dynamic = 'force-dynamic'

export default async function DatasetPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  const { id } = await params
  const d = UUID.test(id) ? await getDataset(id) : null
  if (!d) notFound()
  return (
    <PageBody>
      <PageHeader title={d.name} back={{ href: '/marketing/campaigns?tab=data', label: t('campaigns.tabs.data') }} />
      <DatasetClient id={id} />
    </PageBody>
  )
}

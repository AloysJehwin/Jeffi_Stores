import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { getCampaign } from '@controller/lib/ecom-campaigns/campaigns'
import CampaignViewClient from '../CampaignViewClient'

export const dynamic = 'force-dynamic'

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  const { id } = await params
  const c = await getCampaign(id)
  if (!c) notFound()
  return (
    <PageBody>
      <PageHeader title={c.name} back={{ href: '/marketing/campaigns', label: t('campaigns.title') }} />
      <CampaignViewClient id={id} />
    </PageBody>
  )
}

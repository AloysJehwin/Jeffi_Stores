import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import { getCampaign } from '@controller/lib/ecom-campaigns/campaigns'
import CampaignEditorClient from '../../CampaignEditorClient'

export const dynamic = 'force-dynamic'

export default async function EditCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  const { id } = await params
  const c = await getCampaign(id)
  if (!c) notFound()
  return (
    <PageBody>
      <PageHeader title={t('campaigns.editor.editTitle', { name: c.name })} back={{ href: `/marketing/campaigns/${id}`, label: c.name }} />
      <CampaignEditorClient id={id} />
    </PageBody>
  )
}

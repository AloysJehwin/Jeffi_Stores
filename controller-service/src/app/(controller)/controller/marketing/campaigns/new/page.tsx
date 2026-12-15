import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import CampaignEditorClient from '../CampaignEditorClient'

export const dynamic = 'force-dynamic'

export default async function NewCampaignPage() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  return (
    <PageBody>
      <PageHeader title={t('campaigns.editor.newTitle')} description={t('campaigns.editor.newDescription')} back={{ href: '/marketing/campaigns', label: t('campaigns.title') }} />
      <CampaignEditorClient />
    </PageBody>
  )
}

import { getTranslations } from 'next-intl/server'
import { PageBody, PageHeader } from '@/components/admin/kit/layout'
import { controllerPageArea } from '@/lib/controller-auth/page'
import SegmentEditorClient from '../../SegmentEditorClient'

export const dynamic = 'force-dynamic'

export default async function NewSegmentPage() {
  await controllerPageArea('marketing')
  const t = await getTranslations('controller.marketing')
  return (
    <PageBody>
      <PageHeader title={t('campaigns.segments.newTitle')} description={t('campaigns.segments.newDescription')} back={{ href: '/marketing/campaigns?tab=segments', label: t('campaigns.tabs.segments') }} />
      <SegmentEditorClient />
    </PageBody>
  )
}

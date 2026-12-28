import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { CampaignFormLoading } from '../_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading title={t('campaigns.editor.newTitle')} description={t('campaigns.editor.newDescription')} back={t('campaigns.title')}>
      <CampaignFormLoading />
    </PageLoading>
  )
}

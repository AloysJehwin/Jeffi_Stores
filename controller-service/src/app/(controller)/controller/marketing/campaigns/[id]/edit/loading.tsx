import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { CampaignFormLoading } from '../../_components/skeletons'

// The title names the campaign, so it shimmers.
export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading back={t('campaigns.title')}>
      <CampaignFormLoading />
    </PageLoading>
  )
}

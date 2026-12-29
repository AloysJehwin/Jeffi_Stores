import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { SegmentFormLoading } from '../../_components/skeletons'

export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading title={t('campaigns.segments.newTitle')} description={t('campaigns.segments.newDescription')} back={t('campaigns.tabs.segments')}>
      <SegmentFormLoading />
    </PageLoading>
  )
}

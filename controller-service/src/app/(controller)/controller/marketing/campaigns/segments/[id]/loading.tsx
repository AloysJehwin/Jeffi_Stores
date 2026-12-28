import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { SegmentFormLoading } from '../../_components/skeletons'

// The segment's name shimmers.
export default function Loading() {
  const t = useTranslations('controller.marketing')
  return (
    <PageLoading back={t('campaigns.tabs.segments')}>
      <SegmentFormLoading />
    </PageLoading>
  )
}

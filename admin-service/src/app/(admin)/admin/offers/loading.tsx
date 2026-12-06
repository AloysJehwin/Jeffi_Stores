import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar } from '../products/_components/loading-parts'
import { OffersOverviewLoading } from './OffersLoading'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('offers.title')} description={t('offers.description')}>
      <LoadingTabs tabs={[t('offers.tabs.overview'), t('offers.tabs.bank'), t('offers.tabs.offers'), t('offers.tabs.drafts')]} />
      <div className="space-y-4">
        <LoadingPeriodBar />
        <OffersOverviewLoading />
      </div>
    </PageLoading>
  )
}

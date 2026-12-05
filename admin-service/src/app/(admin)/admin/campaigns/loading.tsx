import { useTranslations } from 'next-intl'
import { PageLoading } from '@/components/admin/kit/skeleton'
import { LoadingPeriodBar, LoadingTabBar } from '../products/_components/loading-parts'
import CampaignsOverviewLoading from './_components/CampaignsOverviewLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('campaigns.page.title')} description={t('campaigns.page.description')}>
      <LoadingTabBar tabs={[t('campaigns.page.tabs.overview'), t('campaigns.page.tabs.campaigns'), t('campaigns.page.tabs.scenarios'), t('campaigns.page.tabs.drafts')]} />
      <div className="space-y-4">
        <LoadingPeriodBar />
        <CampaignsOverviewLoading />
      </div>
    </PageLoading>
  )
}

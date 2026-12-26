import { useTranslations } from 'next-intl'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import CampaignsOverviewLoading from './_components/CampaignsOverviewLoading'

export default function Loading() {
  const t = useTranslations('admin.customers')
  return (
    <PageLoading title={t('campaigns.page.title')} description={t('campaigns.page.description')}>
      <LoadingTabs tabs={[t('campaigns.page.tabs.overview'), t('campaigns.page.tabs.campaigns'), t('campaigns.page.tabs.scenarios'), t('campaigns.page.tabs.drafts')]} period />
      <div className="space-y-4">
        <CampaignsOverviewLoading />
      </div>
    </PageLoading>
  )
}

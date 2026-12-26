import { getTranslations } from 'next-intl/server'
import { LoadingTabs, PageLoading } from '@/components/admin/kit/skeleton'
import { OffersOverviewLoading } from './OffersLoading'
import { INDIA_REGION } from '@/lib/region/store-region'
import { getStoreRegion } from '@/lib/region/store-region-server'

export default async function Loading() {
  const t = await getTranslations('admin.commerce')
  // OffersTabs hides the bank tab outside India.
  const india = (await getStoreRegion().catch(() => INDIA_REGION)).isIndia
  return (
    <PageLoading title={t('offers.title')} description={india ? t('offers.description') : t('offers.abroad.description')}>
      <LoadingTabs tabs={[t('offers.tabs.overview'), ...(india ? [t('offers.tabs.bank')] : []), t('offers.tabs.offers'), t('offers.tabs.drafts')]} period />
      <div className="space-y-4">
        <OffersOverviewLoading />
      </div>
    </PageLoading>
  )
}

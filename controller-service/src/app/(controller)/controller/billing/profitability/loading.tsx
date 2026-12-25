import { useTranslations } from 'next-intl'
import { PageHeader } from '@/components/admin/kit/layout'
import { LoadingTabs } from '@/components/admin/kit/skeleton'
import { ProfitabilityLoading, StorePickerLoading } from '../_components/profitability/skeletons'

export default function Loading() {
  const t = useTranslations('controller.console')
  return (
    <div className="p-4 sm:p-6 space-y-5 max-md:space-y-4" role="status" aria-busy="true" aria-label={t('profitability.loadingAria')}>
      <PageHeader title={t('nav.billing')} description={t('profitability.description')} />
      <div className="relative">
        <LoadingTabs tabs={[t('overview.tab'), t('billing.allStores'), t('profitability.tab')]} active={2} />
        <div className="absolute bottom-1 end-0">
          <StorePickerLoading />
        </div>
      </div>
      <ProfitabilityLoading />
    </div>
  )
}

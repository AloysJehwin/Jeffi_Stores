import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, LoadingTabs, LoadingToolbar, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { PACKING_KPIS } from './_components/overview-kpis'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('packingSlips.title')} description={t('packingSlips.description')}>
      <LoadingTabs tabs={[t('packingSlips.tabs.overview'), t('packingSlips.tabs.slips')]} />
      <div className="space-y-4">
        <Sk className="h-control w-full max-w-2xl rounded-lg" />
        <LoadingToolbar filters={2} />
        {/* i18n-keys: admin.commerce.packingSlips.kpi.* */}
        <LoadingKpis labels={PACKING_KPIS.map(k => t(`packingSlips.kpi.${k}`))} />
        <LoadingSection title={t('packingSlips.needsAttention')} lines={3} />
      </div>
    </PageLoading>
  )
}

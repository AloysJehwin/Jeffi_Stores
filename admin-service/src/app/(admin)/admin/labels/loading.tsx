import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { LABELS_KPIS } from './_components/overview-kpis'

export default function Loading() {
  const t = useTranslations('admin.commerce')
  return (
    <PageLoading title={t('labels.title')} description={t('labels.description')}>
      <div className="space-y-5 max-md:space-y-4">
        <LoadingTabs tabs={[t('labels.overview.tab'), t('labels.overview.generatorTab')]} />
        <div className="space-y-4">
          <Sk className="h-control w-full max-w-2xl rounded-lg" />
          {/* i18n-keys: admin.commerce.labels.kpi.* */}
          <LoadingKpis labels={LABELS_KPIS.map(k => t(`labels.kpi.${k}`))} />
          <LoadingSection title={t('labels.overview.needsAttention')} lines={3} />
        </div>
      </div>
    </PageLoading>
  )
}

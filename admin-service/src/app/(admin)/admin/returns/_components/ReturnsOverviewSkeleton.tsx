import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Returns overview body while its data loads. */
export default function ReturnsOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const nums = [t('returns.cols.requests'), t('returns.cols.units'), t('returns.cols.value')]
  return (
    <>
      <LoadingKpis labels={[t('returns.overview.requests'), t('returns.overview.rate'), t('returns.overview.valueRequested'), t('returns.overview.refunded'), t('returns.overview.timeToClose'), t('returns.overview.openNow')]} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('returns.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('returns.overview.openByStage')} lines={5} />
      </div>
      <LoadingChart title={t('returns.overview.overTime')} height="h-48" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('returns.overview.byReason')} lines={4} />
        <LoadingSection title={t('returns.overview.inspectedCondition')} lines={3} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('returns.overview.mostReturned')}>
          <LoadingTable bare rows={4} columns={[t('returns.cols.product'), ...nums]} numeric={nums} />
        </LoadingSection>
        <LoadingSection title={t('returns.overview.oldestOpen')}>
          <LoadingTable bare rows={4} columns={[t('returns.cols.order'), t('returns.cols.customer'), t('returns.cols.reason'), t('returns.cols.status'), t('returns.cols.raised')]} />
        </LoadingSection>
      </div>
    </>
  )
}

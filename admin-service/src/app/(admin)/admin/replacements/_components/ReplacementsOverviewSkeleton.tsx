import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection } from '@/components/admin/kit/skeleton'

/** The Replacements overview body while its data loads. */
export default function ReplacementsOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  return (
    <>
      <LoadingKpis labels={[t('returns.cols.requests'), t('replacements.overview.rate'), t('returns.overview.openNow'), t('replacements.overview.closed'), t('returns.overview.timeToClose')]} />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <LoadingSection title={t('returns.overview.needsAttention')} lines={3} />
        <LoadingSection title={t('returns.overview.byReason')} lines={4} />
      </div>
    </>
  )
}

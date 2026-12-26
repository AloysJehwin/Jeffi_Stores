import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection } from '@/components/admin/kit/skeleton'
import { SplitRow } from '@/components/admin/kit'

/** The Reviews overview body while its data loads. */
export default function ReviewsOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  return (
    <>
      <LoadingKpis labels={[t('reviews.overview.kpi.newReviews'), t('reviews.overview.kpi.avgRating'), t('reviews.overview.kpi.positive'), t('reviews.overview.kpi.negative'), t('reviews.overview.kpi.withPhotos'), t('reviews.overview.kpi.pending')]} />
      <LoadingSection title={t('reviews.overview.needsAttention')} lines={3} />
      <SplitRow
        scroll="narrow"
        wide={
          <LoadingChart title={t('reviews.overview.perDay')} />
        }
        narrow={
          <LoadingSection title={t('reviews.overview.distribution')} lines={5} />
        }
      />
      <LoadingChart title={t('reviews.overview.ratingTrend')} height="h-44" />
      <LoadingSection title={t('reviews.overview.requests')} lines={3} />
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 md:grid-cols-2 xl:grid-cols-3">
        <LoadingSection title={t('reviews.overview.topRated')} lines={5} />
        <LoadingSection title={t('reviews.overview.lowestRated')} lines={5} />
        <LoadingSection title={t('reviews.overview.mostNegative')} lines={5} />
      </div>
    </>
  )
}

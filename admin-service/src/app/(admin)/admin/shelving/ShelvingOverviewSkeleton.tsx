import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection } from '@/components/admin/kit/skeleton'

/** The Shelving overview body while its data loads. */
export default function ShelvingOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  return (
    <>
      <LoadingKpis
        labels={[
          t('shelving.overview.kpi.locations'),
          t('shelving.overview.kpi.utilisation'),
          t('shelving.overview.kpi.productsShelved'),
          t('shelving.overview.kpi.unshelvedProducts'),
          t('shelving.overview.kpi.shelfMovements'),
          t('shelving.overview.kpi.unitsMoved'),
        ]}
      />
      <LoadingSection title={t('shelving.overview.needsAttention')} lines={3} />
    </>
  )
}

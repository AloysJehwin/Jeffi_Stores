import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection } from '@/components/admin/kit/skeleton'

/** The Warehouses overview body while its data loads. */
export default function WarehousesOverviewSkeleton() {
  const t = useTranslations('admin.warehouses')
  return (
    <>
      <LoadingKpis
        labels={[
          t('overview.kpi.routed'),
          t('overview.kpi.unassigned'),
          t('overview.kpi.differs'),
          t('overview.kpi.failed'),
          t('overview.kpi.unrouted'),
          t('overview.kpi.pickups'),
        ]}
      />
      <LoadingSection title={t('overview.needsAttention')} lines={3} />
    </>
  )
}

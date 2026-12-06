import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The Suppliers overview body while its data loads. */
export default function SuppliersOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const columns = [
    t('suppliers.overview.cols.supplier'),
    t('suppliers.overview.cols.received'),
    t('suppliers.overview.cols.onTime'),
    t('suppliers.overview.cols.lead'),
    t('suppliers.overview.cols.openPos'),
    t('suppliers.overview.cols.payable'),
  ]
  return (
    <>
      <LoadingKpis
        labels={[
          t('suppliers.overview.kpi.received'),
          t('suppliers.overview.kpi.raised'),
          t('suppliers.overview.kpi.paid'),
          t('suppliers.overview.kpi.openPos'),
          t('suppliers.overview.kpi.onTime'),
          t('suppliers.overview.kpi.leadTime'),
          t('suppliers.overview.kpi.payables'),
          t('suppliers.overview.kpi.activeSuppliers'),
        ]}
      />
      <LoadingSection title={t('suppliers.overview.needsAttention')} lines={3} />
      <LoadingChart title={t('suppliers.overview.purchasing')} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="md:col-span-2">
          <LoadingSection title={t('suppliers.overview.topSuppliers')}>
            <LoadingTable bare rows={5} columns={columns} numeric={columns.slice(1)} />
          </LoadingSection>
        </div>
        <LoadingSection title={t('suppliers.overview.latePos')} lines={4} />
      </div>
    </>
  )
}

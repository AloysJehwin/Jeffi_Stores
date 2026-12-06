import { useTranslations } from 'next-intl'
import { LoadingOverviewBody, LoadingTableCard } from '../../products/_components/loading-parts'

/** Overview body while it loads: real KPI labels and the recent-runs table headings. Server-safe. */
export default function InflationOverviewSkeleton() {
  const t = useTranslations('admin.commerce')
  const change = t('inflation.col.change')
  const products = t('inflation.col.products')
  return (
    <LoadingOverviewBody
      kpis={[
        t('inflation.kpi.runs'),
        t('inflation.kpi.productsAffected'),
        t('inflation.kpi.averageChange'),
        t('inflation.rolledBack'),
        t('inflation.kpi.lastRun'),
        t('inflation.kpi.notRepriced'),
      ]}
      panel={
        <LoadingTableCard
          title={t('inflation.recentRuns')}
          columns={[t('inflation.col.category'), change, products, t('inflation.col.state'), t('inflation.col.when')]}
          numeric={[change, products]}
          section
        />
      }
    />
  )
}

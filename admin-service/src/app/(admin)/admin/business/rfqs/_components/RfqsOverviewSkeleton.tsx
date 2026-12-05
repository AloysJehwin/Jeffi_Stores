import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import { SplitRow } from '@/components/admin/kit'

/** The Business RFQs overview body (below the period and filter bars) while its data loads. */
// i18n-keys: admin.customers.business.rfqs.kpi.*
// i18n-keys: admin.customers.business.col.*
export default function RfqsOverviewSkeleton() {
  const t = useTranslations('admin.customers')
  const labels = (['received', 'open', 'awaiting', 'response', 'conversion', 'quoted', 'won', 'rejected'] as const).map(k => t(`business.rfqs.kpi.${k}`))
  const numeric = (['rfqs', 'converted', 'quoted', 'won'] as const).map(k => t(`business.col.${k}`))
  const waiting = [t('business.col.rfq'), t('business.col.company'), t('business.col.status'), t('business.col.waiting')]
  return (
    <>
      <LoadingKpis labels={labels} />
      <LoadingSection title={t('business.needsAttention')} lines={3} />
      <SplitRow
        scroll="narrow"
        wide={
          <LoadingChart title={t('business.rfqs.overview.chartTitle')} />
        }
        narrow={
          <LoadingSection title={t('business.rfqs.overview.byStatus')} lines={6} />
        }
      />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LoadingSection title={t('business.topCustomers')}>
          <LoadingTable bare rows={5} columns={[t('business.col.customer'), ...numeric]} numeric={numeric} />
        </LoadingSection>
        <LoadingSection title={t('business.rfqs.overview.waiting')}>
          <LoadingTable bare rows={5} columns={waiting} numeric={[t('business.col.waiting')]} />
        </LoadingSection>
      </div>
    </>
  )
}

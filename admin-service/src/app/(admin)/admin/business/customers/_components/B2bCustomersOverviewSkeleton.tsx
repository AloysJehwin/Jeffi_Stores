import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'
import { SplitRow } from '@/components/admin/kit'

/** The Business Customers overview body (below the period and filter bars) while its data loads. */
// i18n-keys: admin.customers.business.customers.kpi.*
// i18n-keys: admin.customers.business.col.*
export default function B2bCustomersOverviewSkeleton() {
  const t = useTranslations('admin.customers')
  const labels = (['sales', 'orders', 'avgOrder', 'activeBuyers', 'approvedAccounts', 'newApplications', 'creditOutstanding', 'over30Days'] as const).map(k => t(`business.customers.kpi.${k}`))
  const numeric = (['orders', 'sales', 'outstanding'] as const).map(k => t(`business.col.${k}`))
  return (
    <>
      <LoadingKpis labels={labels} />
      <LoadingSection title={t('business.needsAttention')} lines={3} />
      <LoadingChart title={t('business.customers.kpi.sales')} />
      <SplitRow
        scroll="narrow"
        wide={
          <LoadingSection title={t('business.topCustomers')}>
            <LoadingTable bare rows={5} columns={[t('business.col.customer'), ...numeric]} numeric={numeric} />
          </LoadingSection>
        }
        narrow={
          <LoadingSection title={t('business.customers.overview.applications')} lines={4} />
        }
      />
    </>
  )
}

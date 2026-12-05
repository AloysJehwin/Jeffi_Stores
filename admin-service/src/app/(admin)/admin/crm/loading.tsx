import { useLocale, useTranslations } from 'next-intl'
import { PageLoading, LoadingKpis, LoadingSection, LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { istToday, periodText, presetPeriod, previousPeriod } from './_lib/period'

const KPIS = ['totalCustomers', 'newCustomers', 'activeCustomers', 'repeatRate', 'aov', 'revenuePerCustomer', 'clv', 'atRisk'] as const

function Group({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex items-baseline gap-2 pt-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{title}</p>
      {hint && <p className="text-xs text-foreground-muted">{hint}</p>}
    </div>
  )
}

export default function Loading() {
  const t = useTranslations('admin.customers')
  const locale = useLocale()
  const period = presetPeriod('30d', istToday())
  const label = periodText(period, locale, t)
  const orders = t('crm.overview.col.orders')
  const revenue = t('crm.overview.col.revenue')
  const lifetime = t('crm.overview.col.lifetime')
  return (
    <PageLoading title={t('crm.title')} description={t('crm.period.comparedWith', { period: label, previous: periodText(previousPeriod(period), locale, t) })} actions={2}>
      {/* i18n-keys: admin.customers.crm.overview.kpi.* */}
      <LoadingKpis labels={KPIS.map(k => t(`crm.overview.kpi.${k}`))} />
      <Group title={t('crm.overview.needsAttention')} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <LoadingSection title={t('crm.overview.customerTrends')} lines={5} />
        <LoadingSection title={t('crm.attention.title')} lines={3} />
      </div>
      <Group title={t('crm.overview.customersAndRevenue')} hint={label} />
      <LoadingSection title={t('crm.overview.newVsReturning')}>
        <Sk className="h-48 w-full rounded-lg" />
      </LoadingSection>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <LoadingSection title={t('crm.overview.topCustomers')} className="xl:col-span-3">
          <LoadingTable columns={[t('crm.overview.col.customer'), orders, revenue, lifetime, t('crm.overview.col.lastOrder'), t('crm.overview.col.health')]} numeric={[orders, revenue, lifetime]} rows={6} bare />
        </LoadingSection>
        <LoadingSection title={t('crm.overview.retention')} lines={6} className="xl:col-span-2" />
      </div>
      <Group title={t('crm.overview.health')} hint={t('crm.overview.current')} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <LoadingSection title={t('crm.distribution.title')} lines={3} />
        <LoadingSection title={t('crm.churn.title')} lines={3} />
        <LoadingSection title={t('crm.drops.title')} lines={3} />
      </div>
    </PageLoading>
  )
}

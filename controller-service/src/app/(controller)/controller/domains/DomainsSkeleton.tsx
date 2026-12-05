import { useTranslations } from 'next-intl'
import { LoadingKpis, LoadingSection, LoadingTable } from '@/components/admin/kit/skeleton'

/** The page body's shape while the domains load; server-safe, shared with loading.tsx. */
export default function DomainsSkeleton() {
  const t = useTranslations('controller.console')
  const money = [t('domains.columns.awsCost'), t('domains.columns.charged'), t('domains.columns.margin')]
  const columns = [t('domains.columns.domain'), t('domains.columns.store'), t('domains.columns.status'), t('domains.columns.registered'), t('domains.columns.expires'), t('domains.columns.renewal'), t('domains.columns.autoRenew'), ...money]
  return (
    <div className="space-y-4 min-w-0" aria-busy="true">
      <LoadingKpis labels={[t('domains.kpi.live'), t('domains.kpi.yearlyRevenue'), t('domains.kpi.yearlyCost'), t('domains.kpi.atRisk')]} />
      <LoadingTable columns={columns} numeric={money} title={t('domains.bought')} />
      <LoadingSection title={t('domains.pricing')} lines={4} />
    </div>
  )
}

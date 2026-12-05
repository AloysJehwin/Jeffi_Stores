import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis } from '@/components/admin/kit/skeleton'
import { LoadingAttention, LoadingTableCard } from '../../products/_components/loading-parts'
import { SplitRow } from '@/components/admin/kit'

/** The campaigns overview body (below the period bar) while its data loads. */
export default function CampaignsOverviewLoading() {
  const t = useTranslations('admin.customers')
  const sends = t('campaigns.overview.cols.sends')
  const conv = t('campaigns.overview.cols.conv')
  const revenue = t('campaigns.stats.revenue')
  const numeric = [sends, t('campaigns.overview.cols.push'), t('campaigns.overview.cols.open'), t('campaigns.overview.cols.click'), conv, revenue, t('campaigns.overview.cols.unsub'), t('campaigns.stats.failed')]
  return (
    <div className="space-y-4">
      <LoadingKpis labels={[t('campaigns.overview.kpi.sends'), t('campaigns.overview.kpi.openRate'), t('campaigns.overview.kpi.clickRate'), t('campaigns.overview.kpi.conversions'), revenue, t('campaigns.overview.kpi.unsubscribes')]} />
      <LoadingAttention />
      <SplitRow
        scroll="narrow"
        wide={
          <LoadingChart title={t('campaigns.overview.engagementTitle')} />
        }
        narrow={
          <LoadingTableCard title={t('campaigns.overview.byChannel')} columns={[t('campaigns.overview.cols.channel'), sends, conv, revenue]} numeric={[sends, conv, revenue]} section rows={4} />
        }
      />
      <LoadingTableCard title={t('campaigns.overview.byCampaign')} columns={[t('campaigns.overview.cols.campaign'), ...numeric]} numeric={numeric} section />
    </div>
  )
}

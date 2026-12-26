import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingTabs, Sk } from '@/components/admin/kit/skeleton'
import { ChannelPanelLoading, TableSectionLoading } from '@/components/admin/channels/skeletons'

// Loading shapes for the Amazon Ads console; server-safe so loading.tsx shares them.

export const AMAZON_ADS_TABS = ['overview', 'campaigns', 'keywords', 'searchterms', 'products', 'alerts', 'changes', 'runs']
const KPI_COLS = ['spend', 'sales', 'acos', 'clicks', 'cpc', 'orders']

export function AmazonAdsTabLoading({ tab }: { tab: string }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.amazonAds.cols.*
  const cols = (...keys: string[]) => keys.map(k => t(`amazonAds.cols.${k}`))
  switch (tab) {
    case 'campaigns':
      return <TableSectionLoading title={t('amazonAds.tabs.campaigns')} columns={cols('campaign', 'state', 'targeting', 'dailyBudget', ...KPI_COLS)} numeric={cols('dailyBudget', ...KPI_COLS)} />
    case 'keywords':
      return <TableSectionLoading title={t('amazonAds.tabs.keywords')} columns={cols('keyword', 'match', 'campaignAdGroup', 'state', 'bid', ...KPI_COLS)} numeric={cols('bid', ...KPI_COLS)} />
    case 'searchterms':
      return <TableSectionLoading title={t('amazonAds.tabs.searchterms')} columns={cols('searchTerm', 'campaignAdGroup', ...KPI_COLS)} numeric={cols(...KPI_COLS)} />
    case 'products': {
      const numbers = cols(...KPI_COLS, 'units', 'profitAfterAds')
      return <TableSectionLoading title={t('amazonAds.products.title')} columns={[...cols('product', 'stock'), ...numbers]} numeric={numbers} />
    }
    case 'alerts':
    case 'changes':
    case 'runs':
      return <ChannelPanelLoading tab={tab} />
    default:
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[t('amazonAds.cols.spend'), t('amazonAds.overview.adSales'), ...cols('acos', 'tacos', 'roas', 'orders')]} />
          <LoadingChart title={t('amazonAds.overview.byDay')} />
        </div>
      )
  }
}

/** Everything under the header: account line, tabs, the tab's content. */
export function AmazonAdsBodyLoading({ tab = 'overview', ranged = true }: { tab?: string; ranged?: boolean }) {
  const t = useTranslations('admin.marketing')
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Sk className="h-3.5 w-48" />
      </div>
      {/* i18n-keys: admin.marketing.amazonAds.tabs.* */}
      <LoadingTabs tabs={AMAZON_ADS_TABS.map(id => t(`amazonAds.tabs.${id}`))} active={Math.max(0, AMAZON_ADS_TABS.indexOf(tab))} period={ranged && 'short'} />
      <AmazonAdsTabLoading tab={tab} />
    </>
  )
}

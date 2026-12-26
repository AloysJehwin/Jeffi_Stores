import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingSection, LoadingTabs, Sk } from '@/components/admin/kit/skeleton'
import { ChannelPanelLoading, ChannelProductsLoading, TableSectionLoading } from '@/components/admin/channels/skeletons'

// Loading shapes for the Meta Ads console; server-safe so loading.tsx shares them.

export const META_ADS_TABS = ['overview', 'campaigns', 'adsets', 'ads', 'breakdowns', 'capi', 'products', 'brands', 'alerts', 'changes', 'runs']
const KPI_COLS = ['spend', 'purchases', 'value', 'roas', 'costPerPurchase', 'linkClicks', 'ctr']
const BREAKDOWNS = ['ageGender', 'placement', 'region']

export function MetaAdsTabLoading({ tab }: { tab: string }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.metaAds.cols.*
  const cols = (...keys: string[]) => keys.map(k => t(`metaAds.cols.${k}`))
  switch (tab) {
    case 'campaigns':
    case 'adsets':
    case 'ads':
      return (
        <TableSectionLoading
          // i18n-keys: admin.marketing.metaAds.tabs.*
          title={t(`metaAds.tabs.${tab}`)}
          columns={cols('name', 'status', ...(tab === 'ads' ? [] : ['dailyBudget']), ...KPI_COLS)}
          numeric={cols('dailyBudget', ...KPI_COLS)}
        />
      )
    case 'products':
      return <ChannelProductsLoading channel="meta_ads" />
    case 'brands':
      return <TableSectionLoading title={t('metaAds.brands.title')} columns={[...cols('brand', 'products', 'status', 'set'), '']} numeric={cols('products')} />
    case 'breakdowns':
      return (
        <div className="space-y-5 max-md:space-y-4">
          {BREAKDOWNS.map(b => {
            // i18n-keys: admin.marketing.metaAds.breakdowns.*
            const name = t(`metaAds.breakdowns.${b}`)
            return <TableSectionLoading key={b} title={t('metaAds.breakdowns.title', { breakdown: name })} columns={[name, ...cols(...KPI_COLS)]} numeric={cols(...KPI_COLS)} rows={4} />
          })}
        </div>
      )
    case 'capi':
      return (
        <div className="space-y-5 max-md:space-y-4">
          {/* i18n-keys: admin.marketing.metaAds.capi.* */}
          <LoadingKpis labels={['sent30', 'failed', 'notSent', 'withContact', 'withClickId', 'lastSent'].map(k => t(`metaAds.capi.${k}`))} />
          <LoadingSection title={t('metaAds.capi.setup')} lines={3} />
          <TableSectionLoading title={t('metaAds.capi.recent')} columns={cols('when', 'order', 'value', 'matchedOn', 'status')} numeric={cols('value')} />
        </div>
      )
    case 'alerts':
    case 'changes':
    case 'runs':
      return <ChannelPanelLoading tab={tab} />
    default:
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis
            labels={[t('metaAds.cols.spend'), t('metaAds.overview.purchasesMeta'), t('metaAds.overview.roasMeta'), t('metaAds.overview.trueRoas'), t('metaAds.overview.reach'), t('metaAds.cols.costPerPurchase')]}
          />
          <LoadingChart title={t('metaAds.overview.byDay')} />
        </div>
      )
  }
}

/** Everything under the header: ad account line, tabs, the tab's content. */
export function MetaAdsBodyLoading({ tab = 'overview', ranged = true }: { tab?: string; ranged?: boolean }) {
  const t = useTranslations('admin.marketing')
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Sk className="h-3.5 w-56" />
      </div>
      <LoadingTabs tabs={META_ADS_TABS.map(id => t(`metaAds.tabs.${id}`))} active={Math.max(0, META_ADS_TABS.indexOf(tab))} period={ranged && 'short'} />
      <MetaAdsTabLoading tab={tab} />
    </>
  )
}

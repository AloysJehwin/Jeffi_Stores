import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection, LoadingTable, LoadingToolbar, LoadingTabs, PageLoading, Sk } from '@/components/admin/kit/skeleton'
import { ChannelPanelLoading, ChannelProductsLoading, RangeLoading, TableSectionLoading } from '@/components/admin/channels/skeletons'
import { sharedRouteSpecs } from '@/lib/marketplace/channels'
import type { MarketplaceChannel } from '@/lib/marketplace/types'

// Loading shapes for the Myntra / AJIO consoles and their ads consoles. Server-safe (no client
// imports), so the routes' loading.tsx and the client panels share them.

type Channel = MarketplaceChannel
type AdsChannel = 'myntra_ads' | 'ajio_ads' | 'flipkart_ads'

export const MARKETPLACE_INFO = {
  myntra: { title: 'Myntra', description: 'Orders pushed by Myntra, listings, stock, returns and settlements' },
  ajio: { title: 'AJIO', description: 'Orders and returns from AJIO reports, the stock file, listings and settlements' },
  flipkart: { title: 'Flipkart', description: 'Flipkart shipments, labels and dispatch, listings, stock, returns and settlements' },
  ...Object.fromEntries(sharedRouteSpecs().map(c => [c.id, { title: c.name, description: '' }])),
} as Record<Channel, { title: string; description: string }>
export const MARKETPLACE_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'products', label: 'Products' },
  { id: 'orders', label: 'Orders' },
  { id: 'returns', label: 'Returns' },
  { id: 'listings', label: 'Listings' },
  { id: 'brands', label: 'Brands' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'settlements', label: 'Settlements' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'changes', label: 'Changes' },
  { id: 'runs', label: 'Runs' },
]
export const ADS_TITLE: Record<AdsChannel, string> = { myntra_ads: 'Myntra Ads', ajio_ads: 'AJIO Ads', flipkart_ads: 'Flipkart Ads' }
export const ADS_DESCRIPTION = 'Spend, sales, campaigns and products from the reports you import'
export const ADS_TABS = ['Overview', 'Campaigns', 'Products', 'Import', 'Alerts']
export const IMPORT_HISTORY_COLUMNS = ['Imported', 'File', 'Kind', 'Period', 'Rows', 'Replaced', 'Spend', 'By']

// The constants above are the English ids; the shapes below render the translated labels.
type Translate = ReturnType<typeof useTranslations>
// i18n-keys: admin.marketing.marketplace.adsConsole.history.*
export const importHistoryColumns = (t: Translate) => IMPORT_HISTORY_COLUMNS.map(c => t(`marketplace.adsConsole.history.${c.toLowerCase()}`))

/** Overview tab: KPIs and the recent pushes (MarketplaceOverview). */
export function MarketplaceOverviewLoading() {
  const t = useTranslations('admin.marketing')
  const kpis = ['ordersToday', 'orders7d', 'awaitingAccept', 'breachingSla', 'rtdPending', 'returnsOpen'] as const
  return (
    <div className="space-y-5 max-md:space-y-4">
      {/* i18n-keys: admin.marketing.marketplace.overview.* */}
      <LoadingKpis labels={kpis.map(k => t(`marketplace.overview.${k}`))} />
      <LoadingSection title={t('marketplace.overview.recentPushes')}>
        <Sk className="mb-3 h-3 w-64" />
        <LoadingTable bare columns={[t('marketplace.overview.received'), t('marketplace.overview.event'), t('marketplace.columns.order'), t('marketplace.columns.status')]} rows={5} />
      </LoadingSection>
    </div>
  )
}

function ConnectionLoading({ channel }: { channel?: Channel }) {
  const t = useTranslations('admin.marketing')
  const arrival = channel === 'ajio' ? t('marketplace.console.howArrive') : t('marketplace.common.pushUrl')
  return (
    <LoadingSection title={t('marketplace.console.connection')}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {[t('marketplace.common.mode'), t('marketplace.console.lastEvent'), arrival].map((l, i) => (
          <div key={l} className={`min-w-0 ${i === 2 ? 'sm:col-span-2' : ''}`}>
            <dt className="text-xs text-foreground-muted">{l}</dt>
            <dd className="mt-1">
              <Sk className={`h-4 ${i === 2 ? 'w-80 max-w-full' : 'w-24'}`} />
            </dd>
          </div>
        ))}
      </dl>
    </LoadingSection>
  )
}

export function InventoryLoading() {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.marketplace.inventory.kpi.*
  const kpis = (['withStock', 'waiting', 'pushErrors', 'priceDiffers'] as const).map(k => t(`marketplace.inventory.kpi.${k}`))
  // i18n-keys: admin.marketing.marketplace.inventory.cols.*
  const columns = (['listing', 'ourStock', 'reserved', 'pushed', 'lastPush', 'price'] as const).map(k => t(`marketplace.inventory.cols.${k}`))
  return (
    <div className="space-y-5 max-md:space-y-4">
      <LoadingKpis labels={kpis} />
      <TableSectionLoading title={t('marketplace.inventory.title')} columns={columns} />
      <LoadingSection title={t('marketplace.inventory.bufferTitle')} lines={2} />
    </div>
  )
}

export function SettlementsLoading() {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.marketplace.settlements.cols.*
  const col = (k: string) => t(`marketplace.settlements.cols.${k}`)
  return (
    <div className="space-y-5 max-md:space-y-4">
      <RangeLoading presets={[30, 90, 180, 365]} active={90} />
      <LoadingKpis labels={[t('marketplace.settlements.kpi.toBank'), col('charges'), col('tax'), t('marketplace.settlements.kpi.receivable')]} />
      <TableSectionLoading title={t('marketplace.settlements.payouts')} columns={['settled', 'reference', 'sales', 'charges', 'tax', 'refunds', 'matched'].map(col)} />
      <TableSectionLoading title={t('marketplace.settlements.unsettled')} columns={[t('marketplace.columns.order'), col('marketplaceOrder'), col('value'), col('delivered')]} rows={4} />
    </div>
  )
}

export function ListingsLoading() {
  const t = useTranslations('admin.marketing')
  return (
    <LoadingSection title={t('marketplace.tabs.listings')}>
      <div className="space-y-3">
        <Sk className="h-3 w-3/4" />
        <LoadingToolbar filters={1} />
        <div className="divide-y divide-border-default/60 border-y border-border-default/60">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-3">
              <Sk className="h-10 w-10 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Sk className="h-3.5 w-1/2" />
                <Sk className="h-3 w-1/3" />
              </div>
              <Sk className="hidden h-control w-32 rounded-lg sm:block" />
              <Sk className="hidden h-control w-32 rounded-lg sm:block" />
            </div>
          ))}
        </div>
      </div>
    </LoadingSection>
  )
}

/** A tab's content before its data arrives. Orders and Returns are their tabs' own lists. */
export function MarketplaceTabLoading({ tab, channel }: { tab: string; channel?: Channel }) {
  const t = useTranslations('admin.marketing')
  const order = t('marketplace.columns.order')
  const status = t('marketplace.columns.status')
  switch (tab) {
    case 'products':
      return <ChannelProductsLoading channel={channel ?? 'flipkart'} />
    case 'import':
      return <LoadingSection title={t('marketplace.ajioReports.title')} lines={3} />
    case 'orders':
      return (
        <div className="space-y-4">
          <div className="flex gap-1 overflow-hidden pb-1">
            {/* i18n-keys: admin.marketing.marketplace.queue.buckets.* */}
            {(['new', 'to_pack', 'rtd', 'shipped', 'closed'] as const).map((b, i) => (
              <span key={b} className={`control-sm shrink-0 border ${i === 0 ? 'border-accent-500 bg-accent-500/10 text-accent-600 dark:text-accent-400' : 'border-border-default text-foreground-muted'}`}>
                {t(`marketplace.queue.buckets.${b}`)}
              </span>
            ))}
          </div>
          <LoadingTable toolbar={0} columns={[order, t('marketplace.queue.cols.items'), t('marketplace.queue.cols.amount'), t('marketplace.queue.cols.acceptBy'), status]} />
        </div>
      )
    case 'returns':
      return (
        <LoadingTable
          toolbar={0}
          columns={[t('marketplace.returns.cols.return'), order, t('marketplace.returns.cols.type'), t('marketplace.returns.cols.reason'), t('marketplace.returns.cols.refund'), status, t('marketplace.returns.cols.stock'), t('marketplace.returns.cols.updated')]}
        />
      )
    case 'listings':
      return <ListingsLoading />
    case 'brands':
      return <LoadingTable toolbar={0} columns={[t('marketplace.brandCols.brand'), t('marketplace.brandCols.products'), status, t('marketplace.brandCols.set'), '']} />
    case 'inventory':
      return <InventoryLoading />
    case 'settlements':
      return <SettlementsLoading />
    case 'alerts':
    case 'changes':
    case 'runs':
      return <ChannelPanelLoading tab={tab} />
    default:
      return (
        <div className="space-y-5 max-md:space-y-4">
          <MarketplaceOverviewLoading />
          <ConnectionLoading channel={channel} />
        </div>
      )
  }
}

/** Everything under the console header: tabs and the active tab's content. */
export function MarketplaceBodyLoading({ tab = 'overview', channel }: { tab?: string; channel?: Channel }) {
  const t = useTranslations('admin.marketing')
  const ids = MARKETPLACE_TABS.map(x => x.id)
  if (channel === 'ajio') ids.splice(2, 0, 'import')
  return (
    <>
      {/* i18n-keys: admin.marketing.marketplace.tabs.* */}
      <LoadingTabs tabs={ids.map(id => t(`marketplace.tabs.${id}`))} active={Math.max(0, ids.indexOf(tab))} />
      <MarketplaceTabLoading tab={tab} channel={channel} />
    </>
  )
}

export function MarketplaceLoadingPage({ channel }: { channel: Channel }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.marketplace.info.*
  const description = t(channel === 'myntra' ? 'marketplace.info.myntra.loadingDescription' : `marketplace.info.${channel}.description`)
  return (
    <PageLoading title={MARKETPLACE_INFO[channel].title} description={description} actions={1}>
      <MarketplaceBodyLoading channel={channel} />
    </PageLoading>
  )
}

/** The ads console's tab content before its data arrives. */
export function MarketplaceAdsTabLoading({ tab }: { tab: string }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.marketplace.adsConsole.cols.*
  const col = (k: string) => t(`marketplace.adsConsole.cols.${k}`)
  const kpiCols = [col('spend'), col('sales'), 'ACoS', col('clicks'), 'CTR', 'CPC', col('orders'), col('units')]
  switch (tab) {
    case 'campaigns':
      return <TableSectionLoading title={t('marketplace.adsConsole.tabs.campaigns')} columns={[col('campaign'), col('adGroups'), ...kpiCols]} />
    case 'products':
      return <TableSectionLoading title={t('marketplace.adsConsole.advertised')} columns={[col('product'), col('stock'), ...kpiCols, col('profit')]} />
    default:
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[col('spend'), col('adSales'), 'ACoS', 'ROAS', 'CTR', 'CPC', col('orders')]} />
          <LoadingChart title={t('marketplace.adsConsole.byDay')} />
          <LoadingLines lines={1} />
        </div>
      )
  }
}

export function MarketplaceAdsLoadingPage({ channel }: { channel: AdsChannel }) {
  const t = useTranslations('admin.marketing')
  return (
    <PageLoading title={ADS_TITLE[channel]} description={t('marketplace.adsConsole.description')} actions={1}>
      {/* i18n-keys: admin.marketing.marketplace.adsConsole.tabs.* */}
      <LoadingTabs tabs={ADS_TABS.map(label => t(`marketplace.adsConsole.tabs.${label.toLowerCase()}`))} />
      <MarketplaceAdsTabLoading tab="overview" />
    </PageLoading>
  )
}

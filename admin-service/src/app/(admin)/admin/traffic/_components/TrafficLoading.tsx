import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection, LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { PERIOD_PRESETS } from '@/lib/overview/period'
import type { TrafficTab } from '@/lib/traffic/types'

/** The period bar (30 days by default) while the page loads. */
export function PeriodBarLoading() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex w-fit h-control max-w-full gap-0.5 overflow-hidden rounded-lg border border-border-default bg-surface-elevated p-0.5">
        {PERIOD_PRESETS.map(p => (
          <span key={p.id} className={`flex items-center whitespace-nowrap rounded-md px-2.5 text-xs font-medium ${p.id === '30d' ? 'bg-accent-500 text-white' : 'text-foreground-muted'}`}>
            {p.label}
          </span>
        ))}
      </div>
      <Sk className="h-control w-32 rounded-lg" />
      <Sk className="h-control w-32 rounded-lg" />
    </div>
  )
}

const Table = ({ title, columns, rows = 5, numeric }: { title: string; columns: string[]; rows?: number; numeric?: string[] }) => (
  <LoadingSection title={title}>
    <LoadingTable columns={columns} rows={rows} numeric={numeric} bare />
  </LoadingSection>
)

const Bars = ({ title }: { title: string }) => <LoadingSection title={title} lines={5} />

const Share = ({ title }: { title: string }) => (
  <LoadingSection title={title}>
    <div className="space-y-4">
      <Sk className="mx-auto h-[110px] w-[110px] rounded-full" />
      <LoadingLines lines={3} />
    </div>
  </LoadingSection>
)

/** A traffic tab's body while its data loads; the header, tabs and period bar are already on screen. */
export default function TrafficTabLoading({ tab }: { tab: TrafficTab }) {
  const t = useTranslations('admin.marketing')
  const col = (key: string) => t(`traffic.columns.${key}`)
  // The first column names the breakdown; the rest are numbers.
  const breakdown = (first: string) => [col(first), ...['sessions', 'product', 'cart', 'checkout', 'ordered', 'paid'].map(col)]
  switch (tab) {
    case 'acquisition':
      return (
        <div className="space-y-5">
          <LoadingKpis labels={[t('traffic.columns.sessions'), t('traffic.kpi.onlineOrders'), t('traffic.kpi.attributedOrders'), t('traffic.kpi.paidSessions'), t('traffic.kpi.paidRevenue'), t('traffic.kpi.channels')]} />
          <Table title={t('traffic.sections.byChannel')} columns={[col('channel'), col('sessions'), col('newVisitors'), col('conversion'), col('orders'), col('revenue'), col('revenuePerSession')]} numeric={[col('sessions'), col('newVisitors'), col('conversion'), col('orders'), col('revenue'), col('revenuePerSession')]} />
          <LoadingChart title={t('traffic.sections.paidOrganicByDay')} />
          <Table title={t('traffic.sections.drillDown')} columns={[col('sourceMedium'), col('sessions'), col('conversion'), col('orders'), col('revenue')]} numeric={[col('sessions'), col('conversion'), col('orders'), col('revenue')]} />
        </div>
      )
    case 'behaviour':
      return (
        <div className="space-y-5">
          <Table title={t('traffic.sections.topPages')} columns={[col('page'), col('views'), col('sessions'), col('entries'), col('exits'), col('exitRate')]} numeric={[col('views'), col('sessions'), col('entries'), col('exits'), col('exitRate')]} />
          <Table title={t('traffic.sections.landingPages')} columns={[col('landingPage'), col('sessions'), col('bounce'), col('conversion'), col('revenueTracked')]} numeric={[col('sessions'), col('bounce'), col('conversion'), col('revenueTracked')]} />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Share title={t('traffic.sections.viewsByPageType')} />
            <Bars title={t('traffic.sections.sessionDepth')} />
          </div>
          <LoadingChart title={t('traffic.sections.heatmap')} height="h-44" />
        </div>
      )
    case 'funnel':
      return (
        <div className="space-y-5">
          <LoadingKpis labels={[t('traffic.columns.sessions'), t('traffic.columns.ordered'), t('traffic.columns.paid'), t('traffic.kpi.paymentsStarted'), t('traffic.sections.abandonedCarts'), t('traffic.kpi.abandonedValue')]} />
          <LoadingSection title={t('traffic.sections.funnel')}>
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Sk key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          </LoadingSection>
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Table title={t('traffic.sections.byDevice')} columns={breakdown('device')} numeric={breakdown('device').slice(1)} rows={3} />
            <Table title={t('traffic.sections.byChannel')} columns={breakdown('channel')} numeric={breakdown('channel').slice(1)} rows={3} />
          </div>
          <Table title={t('traffic.sections.abandonedCarts')} columns={[col('customer'), col('items'), col('value'), col('lastAdded')]} numeric={[col('items'), col('value')]} />
        </div>
      )
    case 'products':
      return (
        <div className="space-y-5">
          <LoadingKpis labels={[t('traffic.kpi.productsViewed'), t('traffic.kpi.productViews'), t('traffic.columns.cartAdds'), t('traffic.kpi.productOrders'), t('traffic.columns.revenue'), t('traffic.columns.units')]} />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Bars title={t('traffic.sections.opportunities')} />
            <Bars title={t('traffic.sections.promote')} />
            <Bars title={t('traffic.sections.wishlisted')} />
            <Bars title={t('traffic.sections.backInStock')} />
          </div>
          <Table title={t('traffic.sections.allProducts')} columns={[col('product'), col('views'), col('viewers'), col('cartAdds'), col('orders'), col('units'), col('revenue'), col('viewToCart'), col('cartToOrder'), col('viewToOrder')]} numeric={[col('views'), col('viewers'), col('cartAdds'), col('orders'), col('units'), col('revenue'), col('viewToCart'), col('cartToOrder'), col('viewToOrder')]} />
        </div>
      )
    case 'search':
      return (
        <div className="space-y-5">
          <LoadingKpis labels={[t('traffic.columns.searches'), t('traffic.kpi.uniqueSearchers'), t('traffic.kpi.zeroRate'), t('traffic.kpi.searchToPurchase')]} />
          <Table title={t('traffic.sections.topTerms')} columns={[col('term'), col('searches'), col('searchers'), col('avgResults'), col('zeroResult'), col('clicked'), col('ordered')]} numeric={[col('searches'), col('searchers'), col('avgResults'), col('zeroResult'), col('clicked'), col('ordered')]} />
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <Table title={t('traffic.sections.zeroTerms')} columns={[col('term'), col('searches'), col('lastSearched')]} numeric={[col('searches')]} />
            <Table title={t('traffic.sections.noEngagement')} columns={[col('term'), col('searches'), col('avgResults'), col('clicked')]} numeric={[col('searches'), col('avgResults'), col('clicked')]} />
          </div>
        </div>
      )
    case 'audience':
      return (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {[col('device'), col('browser'), col('operatingSystem'), t('traffic.sections.newReturning'), t('traffic.sections.loggedIn')].map(title => (
              <Share key={title} title={title} />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Bars title={t('traffic.sections.topStates')} />
            <Bars title={t('traffic.sections.topCities')} />
          </div>
        </div>
      )
    case 'realtime':
      return (
        <div className="space-y-5">
          <LoadingKpis labels={[t('traffic.sections.activeSessions'), t('traffic.kpi.pageviews'), t('traffic.columns.orders'), t('traffic.kpi.orderValue')]} />
          <LoadingChart title={t('traffic.sections.pageViewsPerMinute')} height="h-24" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Bars title={t('traffic.sections.pagesBeingViewed')} />
            <Bars title={t('traffic.sections.cameFrom')} />
          </div>
          <Table title={t('traffic.sections.activeSessions')} columns={[col('currentPage'), col('source'), col('device'), col('pages'), col('lastSeen')]} numeric={[col('pages'), col('lastSeen')]} />
          <Table title={t('traffic.sections.ordersLastHour')} columns={[col('order'), col('total'), col('status'), col('source'), col('placed')]} numeric={[col('total')]} />
        </div>
      )
    default:
      return (
        <div className="space-y-5">
          <LoadingKpis labels={[t('traffic.kpi.visitors'), t('traffic.columns.sessions'), t('traffic.kpi.pageviews'), t('traffic.kpi.pagesPerSession'), t('traffic.kpi.bounceRate'), t('traffic.columns.ordersTracked'), t('traffic.columns.conversion'), t('traffic.columns.revenue'), t('traffic.kpi.revenuePerSession')]} />
          <LoadingChart title={t('traffic.sections.sessionsOrdersByDay')} />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            <Bars title={t('traffic.sections.topSources')} />
            <Bars title={t('traffic.sections.topLanding')} />
            <Bars title={t('traffic.sections.topProducts')} />
          </div>
        </div>
      )
  }
}

import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection } from '@/components/admin/kit/skeleton'
import { ChannelPanelLoading, TableSectionLoading } from '@/components/admin/channels/skeletons'

// Loading shapes for the Amazon console tabs; server-safe so loading.tsx shares them.

// i18n-keys: admin.marketing.amazon.tabs.*
// i18n-keys: admin.marketing.amazon.cols.*
export const AMAZON_TAB_KEYS = ['overview', 'products', 'sales', 'orders', 'listings', 'suppressed', 'buybox', 'fees', 'repricer', 'alerts', 'changes', 'runs']

export function AmazonOrdersLoading() {
  const t = useTranslations('admin.marketing')
  const col = (k: string) => t(`amazon.cols.${k}`)
  const stockNumbers = [col('yourStock'), col('heldForAmazon'), col('sentToAmazon'), col('amazonShows')]
  return (
    <div className="space-y-5 max-md:space-y-4">
      <LoadingKpis labels={[t('amazon.orders.kpiOrders'), t('amazon.orders.kpiSales'), t('amazon.orders.kpiAttention')]} />
      <LoadingSection title={t('amazon.orders.settingsTitle')} lines={4} />
      <TableSectionLoading title={t('amazon.orders.ordersTitle')} columns={[col('placed'), col('amazonOrder'), col('ourOrder'), col('amazonStatus'), col('fulfilledBy'), col('total'), col('items'), col('stock')]} numeric={[col('total')]} />
      <TableSectionLoading title={t('amazon.orders.stockTitle')} columns={[col('product'), ...stockNumbers, col('sent')]} numeric={stockNumbers} />
    </div>
  )
}

export function AmazonTabLoading({ tab }: { tab: string }) {
  const t = useTranslations('admin.marketing')
  const cols = (...keys: string[]) => keys.map(k => t(`amazon.cols.${k}`))
  switch (tab) {
    case 'sales': {
      const byProduct = cols('sales', 'units', 'sessions', 'unitSessionPct', 'buyboxPct')
      const payouts = cols('sales', 'fees', 'refunds', 'tcsTds', 'payout')
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={[t('amazon.sales.orderedSales'), ...cols('units', 'sessions'), t('amazon.sales.conversion'), t('amazon.sales.estProfit'), t('amazon.sales.linesWithoutCost')]} />
          <LoadingChart title={t('amazon.sales.byDayTitle')} />
          <TableSectionLoading title={t('amazon.sales.byProductTitle')} columns={[...cols('product'), ...byProduct]} numeric={byProduct} />
          <TableSectionLoading title={t('amazon.sales.settlementsTitle')} columns={[...cols('period', 'paid'), ...payouts]} numeric={payouts} />
        </div>
      )
    }
    case 'orders':
      return <AmazonOrdersLoading />
    case 'suppressed':
      return (
        <TableSectionLoading
          title={t('amazon.suppressed.title')}
          note={t('amazon.suppressed.note')}
          columns={cols('sku', 'title', 'amazonState', 'issues')}
        />
      )
    case 'buybox': {
      const numbers = cols('yourPrice', 'buyboxPrice', 'lowest', 'offers', 'marginNowAtBuybox')
      return <TableSectionLoading title={t('amazon.buybox.title')} columns={[...cols('product', 'buybox'), ...numbers]} numeric={numbers} />
    }
    case 'fees': {
      const numbers = cols('price', 'referral', 'closing', 'shippingFba', 'fees', 'gstOnFees', 'cost', 'margin')
      return <TableSectionLoading title={t('amazon.fees.title')} columns={[...cols('product'), ...numbers]} numeric={numbers} />
    }
    case 'repricer':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <TableSectionLoading title={t('amazon.repricer.suggestedTitle')} columns={cols('product', 'now', 'suggested', 'floor', 'why', 'auto')} numeric={cols('now', 'suggested', 'floor')} />
          <TableSectionLoading title={t('amazon.repricer.rulesTitle')} columns={cols('sku', 'strategy', 'min', 'max', 'minMargin', 'applies')} numeric={cols('min', 'max', 'minMargin')} />
        </div>
      )
    case 'alerts':
    case 'changes':
    case 'runs':
      return <ChannelPanelLoading tab={tab} />
    default:
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingKpis labels={['listings', 'suppressed', 'buyboxWon', 'buyboxLost', 'avgMargin', 'sellingAtLoss'].map(k => t(`amazon.overview.${k}`))} />
          <div className="grid grid-cols-1 gap-5 max-md:gap-4 md:grid-cols-2">
            <LoadingSection title={t('amazon.overview.lastPushTitle')}>
              <LoadingLines lines={1} />
            </LoadingSection>
            <LoadingSection title={t('amazon.overview.buyboxDataTitle')}>
              <LoadingLines lines={1} />
            </LoadingSection>
          </div>
        </div>
      )
  }
}

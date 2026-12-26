import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingKpis, LoadingLines, LoadingSection } from '@/components/admin/kit/skeleton'
import { ChannelPanelLoading, ChannelProductsLoading, TableSectionLoading } from '@/components/admin/channels/skeletons'
import type { MerchantTab } from '@/lib/merchant/console-data'

// Loading shapes for the Merchant Center console tabs; server-safe so loading.tsx shares them.

export const MERCHANT_TABS: MerchantTab[] = [
  'overview',
  'choice',
  'products',
  'issues',
  'performance',
  'competitiveness',
  'insights',
  'bestsellers',
  'promotions',
  'shipping',
  'account',
  'alerts',
  'changes',
  'runs',
]

export function MerchantTabLoading({ tab }: { tab: string }) {
  const t = useTranslations('admin.marketing')
  // i18n-keys: admin.marketing.merchant.cols.*
  const cols = (...keys: string[]) => keys.map(k => t(`merchant.cols.${k}`))
  switch (tab) {
    case 'choice':
      return <ChannelProductsLoading channel="gmc" />
    case 'issues':
      return <LoadingSection title={t('merchant.issues.title')} lines={5} />
    case 'performance':
      return <TableSectionLoading title={t('merchant.performance.title')} columns={cols('product', 'freeClicks', 'adClicks', 'impr', 'ctr', 'conv', 'value')} numeric={cols('freeClicks', 'adClicks', 'impr', 'ctr', 'conv', 'value')} />
    case 'competitiveness':
      return <TableSectionLoading title={t('merchant.competitiveness.title')} columns={cols('product', 'yourPrice', 'benchmark', 'gap', 'clicks30d')} numeric={cols('yourPrice', 'benchmark', 'gap', 'clicks30d')} />
    case 'insights':
      return <TableSectionLoading title={t('merchant.tabs.insights')} columns={cols('product', 'price', 'suggested', 'clicks', 'conversions', 'marginUnit', 'confidence')} numeric={cols('price', 'suggested', 'clicks', 'conversions', 'marginUnit')} />
    case 'bestsellers':
      return <TableSectionLoading title={t('merchant.bestSellers.title')} columns={['#', ...cols('prev', 'product', 'brand', 'category', 'demand', 'you')]} numeric={['#', ...cols('prev')]} />
    case 'promotions':
      return <TableSectionLoading title={t('merchant.tabs.promotions')} columns={cols('promotion', 'offer', 'code', 'starts', 'ends', 'status')} />
    case 'shipping':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingSection title={t('merchant.shipping.title')} lines={3} />
          <TableSectionLoading title={t('merchant.shipping.returnPolicies')} columns={cols('policy', 'window', 'returnShipping', 'page')} rows={3} />
        </div>
      )
    case 'account':
      return (
        <div className="space-y-5 max-md:space-y-4">
          <LoadingSection title={t('merchant.account.title')} lines={3} />
          <TableSectionLoading title={t('merchant.account.programs')} columns={cols('program', 'state', 'stillNeeded')} rows={4} />
        </div>
      )
    case 'alerts':
    case 'changes':
    case 'runs':
      return <ChannelPanelLoading tab={tab} />
    default:
      return (
        <div className="space-y-5 max-md:space-y-4">
          {/* i18n-keys: admin.marketing.merchant.overview.* */}
          <LoadingKpis labels={['clicks', 'impressions', 'ctr', 'freeListingClicks', 'conversions', 'productsApproved'].map(k => t(`merchant.overview.${k}`))} />
          <LoadingChart title={t('merchant.overview.clicksByDay')} />
          <div className="grid grid-cols-1 gap-5 max-md:gap-4 md:grid-cols-3">
            <LoadingSection title={t('merchant.tabs.account')}>
              <LoadingLines lines={2} />
            </LoadingSection>
            <LoadingSection title={t('merchant.overview.lastPush')}>
              <LoadingLines lines={2} />
            </LoadingSection>
            <LoadingSection title={t('merchant.bestSellers.title')}>
              <LoadingLines lines={4} />
            </LoadingSection>
          </div>
        </div>
      )
  }
}

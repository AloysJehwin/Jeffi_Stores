import { useTranslations } from 'next-intl'
import { LoadingChart, LoadingFacts, LoadingKpis, LoadingLines, LoadingSection, Sk } from '@/components/admin/kit/skeleton'
import { RangeLoading, TableSectionLoading } from '@/components/admin/channels/skeletons'
import { humanize } from '@/lib/google-ads/format'

// Loading shapes for the Google Ads console tabs, and the labels they share with the loaded tabs; server-safe so loading.tsx shares them.

type T = ReturnType<typeof useTranslations>

const GOOGLE_ADS_TABS = ['overview', 'campaigns', 'adgroups', 'keywords', 'products', 'locations', 'recommendations', 'changes', 'conversions', 'experiments', 'audiences', 'sync', 'drafts']
const METRICS = ['cost', 'impr', 'clicks', 'ctr', 'avgCpc', 'conv', 'convValue', 'roas']

// i18n-keys: admin.marketing.googleAds.columns.*
const cols = (t: T, keys: string[]) => keys.map(k => t(`googleAds.columns.${k}`))
export const uploadLogColumns = (t: T) => cols(t, ['queued', 'order', 'kind', 'value', 'click', 'adsConsent', 'status', 'detail'])
export const conversionActionColumns = (t: T) => cols(t, ['action', 'type', 'category', 'counting', 'goal', 'status'])
export const changeLogColumns = (t: T) => cols(t, ['when', 'what', 'result', 'by'])
// i18n-keys: admin.marketing.googleAds.tabs.*
export const googleAdsTabLabels = (t: T) => GOOGLE_ADS_TABS.map(id => t(`googleAds.tabs.${id}`))

/** Options for `d.toLocaleString('en-IN')`, for formatDate. */
export const DATE_TIME: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }

// Our own job and row statuses (not Google's codes): capitalised for badges, `statusInline` inside a sentence.
// i18n-keys: admin.marketing.googleAds.status.*
// i18n-keys: admin.marketing.googleAds.statusInline.*
export function statusText(t: T, status: string | null | undefined, ns: 'status' | 'statusInline' = 'status') {
  const key = `googleAds.${ns}.${String(status ?? '').replace(/_(\w)/g, (_, c) => c.toUpperCase())}`
  if (status && t.has(key)) return t(key)
  return ns === 'status' ? humanize(status) : String(status)
}

/** Preset buttons and the two date fields above the reports. */
export function GoogleAdsRangeLoading() {
  const t = useTranslations('admin.marketing')
  return (
    <div className="flex flex-wrap items-center gap-2">
      <RangeLoading />
      <div className="flex items-center gap-2 text-xs text-foreground-muted">
        <Sk className="h-control w-36 rounded-lg" />
        {t('googleAds.page.rangeTo')}
        <Sk className="h-control w-36 rounded-lg" />
      </div>
    </div>
  )
}

/** Overview > Alerts card while its rules load. */
export function AdsAlertsLoading() {
  const t = useTranslations('admin.marketing')
  return (
    <LoadingSection title={t('googleAds.sections.alerts')}>
      <LoadingLines lines={2} />
    </LoadingSection>
  )
}

export function GoogleAdsTabLoading({ tab }: { tab: string }) {
  const t = useTranslations('admin.marketing')
  const c = (...keys: string[]) => cols(t, keys)
  const metrics = c(...METRICS)
  switch (tab) {
    case 'campaigns':
      return <TableSectionLoading title={t('googleAds.sections.campaigns')} columns={[...c('campaign', 'status', 'type', 'budget', 'bidStrategy'), ...metrics]} numeric={[...c('budget'), ...metrics]} />
    case 'adgroups':
      return (
        <div className="space-y-5">
          <TableSectionLoading title={t('googleAds.sections.adGroups')} columns={[...c('adGroup', 'campaign', 'status', 'maxCpc'), ...metrics]} numeric={[...c('maxCpc'), ...metrics]} />
          <TableSectionLoading title={t('googleAds.sections.ads')} columns={[...c('ad', 'status', 'policy'), ...metrics.slice(0, 6)]} numeric={metrics} />
        </div>
      )
    case 'keywords':
      return (
        <div className="space-y-5">
          <TableSectionLoading title={t('googleAds.sections.searchTerms')} columns={[...c('searchTerm', 'matchedKeyword'), ...metrics]} numeric={metrics} />
          <TableSectionLoading title={t('googleAds.sections.keywords')} columns={[...c('keyword', 'match', 'adGroup', 'qs'), ...metrics]} numeric={[...c('qs'), ...metrics]} />
        </div>
      )
    case 'products':
      return (
        <div className="space-y-5">
          <LoadingKpis labels={[t('googleAds.kpi.outOfStockSpend'), t('googleAds.kpi.lossSpend'), t('googleAds.kpi.flaggedItems')]} />
          <TableSectionLoading title={t('googleAds.sections.shoppingItems')} columns={[...c('item', 'stock', 'price', 'unitMargin'), ...metrics]} numeric={[...c('stock', 'price', 'unitMargin'), ...metrics]} />
          <LoadingSection title={t('googleAds.sections.bestSellersMissing')} lines={4} />
        </div>
      )
    case 'locations':
      return <TableSectionLoading title={t('googleAds.sections.locations')} columns={[...c('location'), ...metrics]} numeric={metrics} />
    case 'recommendations':
      return <TableSectionLoading title={t('googleAds.sections.recommendations')} columns={c('recommendation', 'campaign', 'extraClicks', 'extraConv', 'extraCost', 'profitEffect', 'stock')} numeric={c('extraClicks', 'extraConv', 'extraCost', 'profitEffect')} />
    case 'changes':
      return (
        <div className="space-y-5">
          <TableSectionLoading title={t('googleAds.sections.changesHere')} columns={changeLogColumns(t)} rows={4} />
          <TableSectionLoading title={t('googleAds.sections.changeHistory')} columns={c('when', 'what', 'campaign', 'fields', 'by')} />
        </div>
      )
    case 'conversions':
      return (
        <div className="space-y-5">
          <LoadingSection title={t('googleAds.sections.serverPurchases')} lines={5} />
          <LoadingKpis labels={[t('googleAds.status.uploaded'), t('googleAds.status.pending'), t('googleAds.status.failed'), t('googleAds.status.skipped')]} />
          <TableSectionLoading title={t('googleAds.sections.conversionActions')} columns={conversionActionColumns(t)} rows={3} />
          <LoadingSection title={t('googleAds.sections.importSummary')} lines={3} />
          <TableSectionLoading title={t('googleAds.sections.uploadLog')} columns={uploadLogColumns(t)} numeric={c('value')} />
        </div>
      )
    case 'experiments':
      return (
        <div className="space-y-5">
          <LoadingSection title={t('googleAds.sections.experiments')} lines={3} />
          <LoadingSection title={t('googleAds.sections.newExperiment')} lines={4} />
        </div>
      )
    case 'audiences':
      return <TableSectionLoading title={t('googleAds.sections.audiences')} columns={c('list', 'on', 'inSegment', 'uploaded', 'googleSize', 'matchRate', 'lastRefresh')} numeric={c('inSegment', 'uploaded', 'googleSize', 'matchRate')} />
    case 'sync':
      return <TableSectionLoading title={t('googleAds.sections.syncHistory')} columns={c('started', 'mode', 'status', 'dates', 'rows', 'errors')} />
    default:
      return (
        <div className="space-y-5">
          <LoadingKpis labels={['spend', 'impressions', 'clicks', 'ctr', 'avgCpc', 'conversions', 'convValue', 'roasGoogle', 'costPerConv', 'optimizationScore'].map(k => t(`googleAds.kpi.${k}`))} />
          <AdsAlertsLoading />
          <LoadingSection title={t('googleAds.sections.ordersFromAds')}>
            <LoadingKpis labels={['orders', 'netRevenue', 'trueRoas', 'grossProfit', 'poas', 'profitAfterAds'].map(k => t(`googleAds.kpi.${k}`))} />
          </LoadingSection>
          <LoadingChart title={t('googleAds.sections.trend')} />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            <LoadingSection title={t('googleAds.sections.byNetwork')}>
              <Sk className="mx-auto h-36 w-36 rounded-full" />
            </LoadingSection>
            <LoadingSection title={t('googleAds.sections.byDevice')}>
              <Sk className="mx-auto h-36 w-36 rounded-full" />
            </LoadingSection>
            <LoadingSection title={t('googleAds.sections.accountHealth')}>
              <LoadingFacts labels={['optimizationScore', 'disapprovedAds', 'adsWithPolicyIssues', 'lastSync'].map(k => t(`googleAds.kpi.${k}`))} />
            </LoadingSection>
          </div>
        </div>
      )
  }
}

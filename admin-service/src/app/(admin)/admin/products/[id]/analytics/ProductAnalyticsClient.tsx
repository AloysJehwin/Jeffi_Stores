'use client'

import { useTranslations } from 'next-intl'
import { Card, GroupLabel } from '@/components/admin/kit'
import { useDaysPeriod } from '@/components/admin/kit/period'
import { AfterKpis, ProfitKpis, SalesKpis, StockKpis } from './_components/AnalyticsKpis'
import { AnalyticsToolbar } from './_components/AnalyticsToolbar'
import { FunnelCard } from './_components/FunnelCard'
import { PreviewCard } from './_components/PreviewCard'
import { PricePart } from './_components/PricePart'
import { TrafficCard } from './_components/TrafficCard'
import { BuyerRow, ReferrerRow, VariantTable } from './_components/rows'
import { useProductAnalytics } from './_components/useProductAnalytics'
import { aggregate, busy, granularityFor, type AnalyticsData } from './_components/analytics'

export default function ProductAnalyticsClient({ productId, initial }: { productId: string; initial: AnalyticsData }) {
  const t = useTranslations('admin.commerce')
  const { data, days, loading, changeRange, pickItem } = useProductAnalytics(productId, initial)
  // Changed cards follow the picked days (not the product).
  const cardPeriod = useDaysPeriod(days)

  // How long the traffic list is decides where these cards stand, so that both columns are about as high.
  const trafficRows = busy(aggregate(data.timeSeries, granularityFor(data.timeSeries.length))).length
  const short = trafficRows <= 10
  const referrers = (
    <PreviewCard
      title={t('products.analytics.topReferrers')}
      rows={data.referrers}
      empty={t('products.analytics.noReferrers')}
      summary={t('products.analytics.sourcesSummary', { count: data.referrers.length, days })}
      preview={(rows, more) => (
        <div className="space-y-2.5">
          {rows.map(r => (
            <ReferrerRow key={r.referrer} r={r} />
          ))}
          {more}
        </div>
      )}
      full={rows => (
        <div className="space-y-2.5 py-1">
          {rows.map(r => (
            <ReferrerRow key={r.referrer} r={r} />
          ))}
        </div>
      )}
    />
  )

  return (
    <div className="space-y-5 max-md:space-y-4">
      <AnalyticsToolbar product={data.product} days={days} loading={loading} onRange={changeRange} />
      <div className="space-y-3">
        <GroupLabel title={t('products.analytics.groups.sales')} />
        <SalesKpis data={data} period={cardPeriod} />
      </div>
      {data.profit && (
        <div className="space-y-3">
          <GroupLabel title={t('products.analytics.groups.profit')} />
          <ProfitKpis data={data} period={cardPeriod} />
        </div>
      )}
      <PricePart productId={productId} data={data} period={cardPeriod} onItem={pickItem} busy={loading} />
      {data.stock && (
        <div className="space-y-3">
          <GroupLabel title={t('products.analytics.groups.stock')} />
          <StockKpis data={data} period={cardPeriod} />
        </div>
      )}
      <div className="space-y-3">
        <GroupLabel title={t('products.analytics.groups.after')} />
        <AfterKpis data={data} period={cardPeriod} />
      </div>

      <GroupLabel title={t('products.analytics.groups.visits')} />
      {/* Both columns end on one line: the last card of the shorter one takes what is left. */}
      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-5 max-md:gap-4 lg:col-span-2 [&>:last-child]:grow">
          <TrafficCard key={data.days} series={data.timeSeries} period={cardPeriod} />
          {short && referrers}
        </div>
        <div className="flex min-w-0 flex-col gap-5 max-md:gap-4 [&>:last-child]:grow">
          <FunnelCard totals={data.totals} period={cardPeriod} />
          {!short && referrers}
          <PreviewCard
            title={t('products.analytics.recentBuyers')}
            rows={data.recentBuyers}
            shown={trafficRows <= 6 ? 3 : undefined}
            empty={t('products.analytics.noBuyers')}
            summary={t('products.analytics.ordersSummary', { count: data.recentBuyers.length, days })}
            preview={(rows, more) => (
              <div className="space-y-2.5">
                {rows.map((b, i) => (
                  <BuyerRow key={`${b.orderNumber}-${b.createdAt}-${i}`} b={b} />
                ))}
                {more}
              </div>
            )}
            full={rows => (
              <div className="divide-y divide-border-default">
                {rows.map((b, i) => (
                  <BuyerRow key={`${b.orderNumber}-${b.createdAt}-${i}`} b={b} large />
                ))}
              </div>
            )}
          />
        </div>
      </div>

      {[...data.variantBreakdown, ...(data.price?.items ?? [])].some(v => v.key !== 'product') && (
        <Card flush title={t('products.analytics.variantBreakdown')}>
          <VariantTable rows={data.variantBreakdown} money={!!data.profit} />
        </Card>
      )}
    </div>
  )
}

'use client'

import { useTranslations } from 'next-intl'
import { useDaysPeriod } from '@/components/admin/kit/period'
import { AnalyticsKpis } from './_components/AnalyticsKpis'
import { AnalyticsToolbar } from './_components/AnalyticsToolbar'
import { PreviewCard } from './_components/PreviewCard'
import { TrafficCard } from './_components/TrafficCard'
import { BuyerRow, ReferrerRow, VariantTable } from './_components/rows'
import { useProductAnalytics } from './_components/useProductAnalytics'
import type { AnalyticsData } from './_components/analytics'

export default function ProductAnalyticsClient({ productId, initial }: { productId: string; initial: AnalyticsData }) {
  const t = useTranslations('admin.commerce')
  const { data, days, loading, changeRange } = useProductAnalytics(productId, initial)
  // Changed cards follow the picked days (not the product).
  const cardPeriod = useDaysPeriod(days)

  return (
    <div className="space-y-5 max-md:space-y-4">
      <AnalyticsToolbar product={data.product} days={days} loading={loading} onRange={changeRange} />
      <AnalyticsKpis totals={data.totals} period={cardPeriod} />

      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <TrafficCard series={data.timeSeries} period={cardPeriod} />
        </div>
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
      </div>

      <div className="grid grid-cols-1 gap-5 max-md:gap-4 lg:grid-cols-2">
        <PreviewCard
          title={t('products.analytics.variantBreakdown')}
          rows={data.variantBreakdown}
          empty={t('products.analytics.noPaidOrders')}
          summary={t('products.analytics.variantsSummary', { count: data.variantBreakdown.length, days })}
          moreClassName="pt-2.5 pb-0.5"
          preview={(rows, more) => (
            <div className="overflow-x-auto">
              <VariantTable rows={rows} />
              {more}
            </div>
          )}
          full={rows => (
            <div className="overflow-x-auto">
              <VariantTable rows={rows} />
            </div>
          )}
        />
        <PreviewCard
          title={t('products.analytics.recentBuyers')}
          rows={data.recentBuyers}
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
  )
}

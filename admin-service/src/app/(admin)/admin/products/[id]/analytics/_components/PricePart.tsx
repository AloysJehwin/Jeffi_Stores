'use client'

import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import { ChartCard, GroupLabel, numStr, pct } from '@/components/admin/kit'
import PriceHistoryPanel from '@/components/admin/product-form/PriceHistoryPanel'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { Period } from '@/lib/overview/period'
import { PriceKpis } from './AnalyticsKpis'
import { PriceEffects } from './PriceEffects'
import { StepChart, valueOn } from './StepChart'
import { axisPrice, price, wholeMoney, type AnalyticsData } from './analytics'

const BARS = 'rgb(59 130 246)'
const SELLING = 'rgb(16 185 129)'
const BUYING = 'rgb(168 85 247)'

/** One item's price: where it stands, what was sold at it, what each change did, what is left of it, and all its versions. */
export function PricePart({ productId, data, period, onItem, busy }: { productId: string; data: AnalyticsData; period?: Period | null; onItem: (item: string) => void; busy: boolean }) {
  const t = useTranslations('admin.commerce')
  const cur = useStoreConfig().region?.currency
  const p = data.price
  const show = (v: number | null) => price(v, cur)
  return (
    <>
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
          <GroupLabel title={t('products.analytics.groups.price')} />
          {p && p.items.length > 1 && (
            <div className="w-64 max-md:w-full">
              <AdminSelect sm value={p.item} onChange={onItem} disabled={busy} ariaLabel={t('productForm.priceHistory.item')} options={p.items.map(i => ({ value: i.key, label: i.name }))} />
            </div>
          )}
        </div>
        {p && <PriceKpis data={data} period={period} />}
      </div>
      {p && (
        <WidgetArea area="products.detail.analytics.price_cards" period={period} kind="blocks" cols={1} className="grid grid-cols-1 gap-5 max-md:gap-4">
          <ChartCard key="sales" title={t('products.analytics.priceAndSales')} hint={t(`products.analytics.granularity.${p.bucket === 'week' ? 'weekly' : 'daily'}`)}>
            <StepChart
              period={data.period}
              lines={[{ key: 'selling', label: t('productForm.priceHistory.kinds.selling'), color: SELLING, steps: p.line }]}
              bars={p.bars.map(b => ({ from: b.from, to: b.to, value: b.units }))}
              barColor={BARS}
              barLabel={t('products.analytics.units')}
              marks={p.marks.map(m => m.day)}
              format={v => axisPrice(v, cur)}
              label={t('products.analytics.priceAndSales')}
              tip={(from, to) => {
                const bar = p.bars.find(b => b.from === from)
                const then = valueOn(p.line, from)
                const now = valueOn(p.line, to)
                const before = p.marks.find(m => m.day === from)?.from ?? then
                return [
                  { label: t('products.analytics.units'), value: numStr(bar?.units ?? 0, cur), color: BARS },
                  { label: t('products.analytics.revenue'), value: wholeMoney(bar?.revenue ?? 0, cur), color: 'transparent' },
                  { label: t('productForm.priceHistory.kinds.selling'), value: before === now ? show(now) : `${show(before)} → ${show(now)}`, color: SELLING },
                ]
              }}
            />
          </ChartCard>
          <PriceEffects key="effects" effects={p.effects} money={!!p.margin} />
          {p.margin && (
            <ChartCard key="margin" title={t('products.analytics.marginOverTime')} hint={t('products.analytics.withoutTax')}>
              {p.margin.buying.some(s => s.value != null) ? (
                <StepChart
                  period={data.period}
                  zero
                  lines={[
                    { key: 'selling', label: t('productForm.priceHistory.kinds.selling'), color: SELLING, steps: p.margin.selling },
                    { key: 'buying', label: t('products.analytics.buyingPrice'), color: BUYING, steps: p.margin.buying },
                  ]}
                  format={v => axisPrice(v, cur)}
                  label={t('products.analytics.marginOverTime')}
                  tip={day => {
                    const sold = valueOn(p.margin!.selling, day)
                    const bought = valueOn(p.margin!.buying, day)
                    return [
                      { label: t('productForm.priceHistory.kinds.selling'), value: show(sold), color: SELLING },
                      { label: t('products.analytics.buyingPrice'), value: show(bought), color: BUYING },
                      { label: t('products.analytics.margin'), value: sold && bought != null ? pct((sold - bought) / sold) : '-', color: 'transparent' },
                    ]
                  }}
                />
              ) : (
                <p className="text-sm text-foreground-muted">{t('products.analytics.noCost')}</p>
              )}
            </ChartCard>
          )}
        </WidgetArea>
      )}
      <PriceHistoryPanel productId={productId} />
    </>
  )
}

import { useLocale, useTranslations } from 'next-intl'
import { ltrText } from '@jeffi/i18n'
import { Kpi, changeStr, numStr, pct } from '@/components/admin/kit'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { price, wholeMoney, type AnalyticsData } from './analytics'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { delta, ratio, type Period } from '@/lib/overview/period'

interface Props {
  data: AnalyticsData
  period?: Period | null
}

/** What sold and who came. The cards i0 to i4 are older than the rest: saved layouts know them by those names. */
export function SalesKpis({ data, period }: Props) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()
  const cur = useStoreConfig().region?.currency
  const { totals, before, customers } = data
  return (
    <WidgetArea area="products.detail.analytics.kpis" period={period}>
      <Kpi key="i3" label={t('products.analytics.revenue')} value={wholeMoney(totals.revenue, cur)} delta={delta(totals.revenue, before.revenue)} sub={india ? t('products.analytics.perView', { amount: totals.revenuePerView }) : t('products.abroad.perView', { amount: f.money(Number(totals.revenuePerView)) })} />
      <Kpi key="i2" label={t('products.analytics.orders')} value={numStr(totals.orders, cur)} delta={delta(totals.orders, before.orders)} />
      <Kpi key="units" label={t('products.analytics.units')} value={numStr(totals.quantitySold, cur)} delta={delta(totals.quantitySold, before.quantitySold)} />
      <Kpi key="avg_price" label={t('products.analytics.avgPrice')} value={price(totals.avgPrice, cur)} delta={delta(totals.avgPrice, before.avgPrice)} sub={t('products.analytics.perPiece')} />
      <Kpi key="customers" label={t('products.analytics.customers')} value={numStr(customers.people, cur)} delta={delta(customers.people, customers.before.people)} sub={t('products.analytics.customersSub', { fresh: numStr(customers.people - customers.returning, cur), back: numStr(customers.returning, cur) })} />
      <Kpi key="i0" label={t('products.analytics.views')} value={numStr(totals.views, cur)} delta={delta(totals.views, before.views)} sub={t('products.analytics.unique', { count: numStr(totals.uniqueViewers, cur) })} />
      {/* No change: a cart is emptied by its order, so the days before always hold fewer than they had. */}
      <Kpi key="i1" label={t('products.analytics.cartAdds')} value={numStr(totals.cartAdds, cur)} sub={totals.activeCarts > 0 ? t('products.analytics.activeNow', { count: totals.activeCarts }) : undefined} />
      <Kpi key="i4" label={t('products.analytics.conversion')} value={`${totals.conversionRate}%`} delta={delta(totals.conversionRate, before.conversionRate)} sub={t('products.analytics.cartToOrder', { rate: totals.cartConversionRate })} highlight={totals.conversionRate >= 5} />
    </WidgetArea>
  )
}

/** What it earned, by the orders' own profit rule. Only for who may see finance: the data has none else. */
export function ProfitKpis({ data, period }: Props) {
  const t = useTranslations('admin.commerce')
  const cur = useStoreConfig().region?.currency
  if (!data.profit) return null
  const { now, before } = data.profit
  const costs = now.profit == null ? t('products.analytics.noCost') : now.costedLines < now.lines ? t('products.analytics.costedLines', { known: numStr(now.costedLines, cur), count: numStr(now.lines, cur) }) : undefined
  return (
    <WidgetArea area="products.detail.analytics.profit" period={period}>
      <Kpi key="profit" label={t('products.analytics.profit')} value={now.profit == null ? '-' : wholeMoney(now.profit, cur)} delta={before.profit != null && before.profit > 0 ? delta(now.profit, before.profit) : null} sub={costs} />
      <Kpi key="margin" label={t('products.analytics.margin')} value={pct(now.margin)} delta={before.margin != null && before.margin > 0 ? delta(now.margin, before.margin) : null} />
      <Kpi key="cost" label={t('products.analytics.costPerPiece')} value={price(now.costPerPiece, cur)} delta={delta(now.costPerPiece, before.costPerPiece)} invert />
      <Kpi key="discount" label={t('products.analytics.discount')} value={wholeMoney(now.discount, cur)} delta={delta(now.discount, before.discount)} invert sub={now.discountShare == null ? undefined : t('products.analytics.ofRevenue', { share: pct(now.discountShare) })} />
    </WidgetArea>
  )
}

export function PriceKpis({ data, period }: Props) {
  const t = useTranslations('admin.commerce')
  const locale = useLocale()
  const f = useStoreFormatters()
  const cur = useStoreConfig().region?.currency
  if (!data.price) return null
  const p = data.price.figures
  const ltr = (v: string) => ltrText(v, locale)
  return (
    <WidgetArea area="products.detail.analytics.price" period={period}>
      <Kpi key="now" label={t('products.analytics.priceNow')} value={price(p.now, cur)} delta={p.before === p.now ? null : delta(p.now, p.before)} sub={p.last ? t('products.analytics.sinceDay', { date: f.date(p.last.at) }) : t('products.analytics.neverChanged')} />
      <Kpi
        key="last"
        label={t('products.analytics.lastChange')}
        value={p.last?.change == null ? '-' : changeStr(p.last.change, { plus: true })}
        sub={p.last ? t('products.analytics.changeLine', { prices: ltr(`${price(p.last.from, cur)} → ${price(p.last.to, cur)}`), date: f.date(p.last.at) }) : undefined}
      />
      <Kpi key="changes" label={t('products.analytics.priceChanges')} value={numStr(p.changes, cur)} sub={t('products.analytics.before', { count: numStr(p.changesBefore, cur) })} />
      <Kpi key="range" label={t('products.analytics.priceRange')} value={p.low == null ? '-' : p.low === p.high ? price(p.low, cur) : ltr(`${price(p.low, cur)} – ${price(p.high, cur)}`)} sub={t('products.analytics.lastYear')} />
      <Kpi key="got" label={t('products.analytics.gotShare')} value={pct(ratio(p.got, p.shown))} sub={p.got == null ? t('products.analytics.nothingSold') : t('products.analytics.gotSub', { got: price(p.got, cur), shown: price(p.shown, cur) })} />
    </WidgetArea>
  )
}

/** Only for who may see stock; a download has none. What stood on the shelf earlier is not kept, so nothing is compared. */
export function StockKpis({ data, period }: Props) {
  const t = useTranslations('admin.commerce')
  const cur = useStoreConfig().region?.currency
  if (!data.stock) return null
  const s = data.stock
  const sold = data.totals.quantitySold
  return (
    <WidgetArea area="products.detail.analytics.stock" period={period}>
      <Kpi key="on_hand" label={t('products.analytics.onHand')} value={numStr(s.onHand, cur)} highlight={s.onHand === 0} />
      <Kpi key="days" label={t('products.analytics.daysLeft')} value={s.daysLeft == null ? '-' : t('products.analytics.days', { count: s.daysLeft, shown: numStr(s.daysLeft, cur) })} sub={t(s.daysLeft == null ? 'products.analytics.nothingSold' : 'products.analytics.atThisPace')} />
      <Kpi key="sold" label={t('products.analytics.sellThrough')} value={pct(s.sellThrough)} sub={t('products.analytics.soldAndLeft', { sold: numStr(sold, cur), left: numStr(s.onHand, cur) })} />
      <Kpi key="value" label={t('products.analytics.stockValue')} value={s.value == null ? '-' : wholeMoney(s.value, cur)} sub={s.uncosted > 0 ? t('products.analytics.uncosted', { count: numStr(s.uncosted, cur) }) : undefined} />
    </WidgetArea>
  )
}

export function AfterKpis({ data, period }: Props) {
  const t = useTranslations('admin.commerce')
  const cur = useStoreConfig().region?.currency
  const a = data.after
  const back = ratio(a.returned, a.sold)
  return (
    <WidgetArea area="products.detail.analytics.after" period={period}>
      <Kpi key="returns" label={t('products.analytics.returns')} value={pct(back)} delta={delta(back, ratio(a.returnedBefore, a.soldBefore))} invert sub={t('products.analytics.returnsSub', { back: numStr(a.returned, cur), sold: numStr(a.sold, cur) })} />
      <Kpi key="rating" label={t('products.analytics.rating')} value={a.rating == null ? '-' : a.rating.toFixed(1)} sub={a.reviews ? t('products.analytics.reviews', { count: numStr(a.reviews, cur), fresh: numStr(a.newReviews, cur) }) : t('products.analytics.noReviews')} />
      <Kpi key="wishlists" label={t('products.analytics.wishlists')} value={numStr(a.wishlists, cur)} sub={t('products.analytics.wishlisted', { count: numStr(a.wishlisted, cur) })} />
    </WidgetArea>
  )
}

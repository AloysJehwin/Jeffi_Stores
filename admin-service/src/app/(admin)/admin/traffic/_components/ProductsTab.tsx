'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import { Empty, Kpi, Section, inputCls, type Col } from '@/components/admin/channels/ui'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'
import { CardTable as Table } from '@/components/admin/kit/card-table'
import type { ProductRow, ProductsData } from '@/lib/traffic/types'
import { HBars } from '@/components/admin/traffic/charts'
import { Note, rateText, ratio } from './shared'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const name = (id: string, n: string) => (
  <ProductLink productId={id} name={n} className="hover:text-accent-600">
    {n}
  </ProductLink>
)

export default function ProductsTab({ data }: { data: ProductsData }) {
  const t = useTranslations('admin.marketing')
  const { count, money } = useStoreKpiFormats()
  const [q, setQ] = useState('')
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? data.products.filter(p => p.name.toLowerCase().includes(s) || p.slug.includes(s)) : data.products
  }, [data.products, q])

  if (!data.products.length && !data.wishlisted.length && !data.backInStock.length)
    return <Empty msg={t('traffic.products.empty')} />

  const sum = (f: (p: ProductRow) => number) => data.products.reduce((s, p) => s + f(p), 0)
  const views = sum(p => p.views)
  const adds = sum(p => p.cartAdds)
  const orders = sum(p => p.orders)

  const cols: Col<ProductRow>[] = [
    { key: 'name', label: t('traffic.columns.product'), sort: r => r.name, render: r => <span title={r.name} className="block max-w-[260px] truncate">{name(r.productId, r.name)}</span> },
    { key: 'views', label: t('traffic.columns.views'), num: true, sort: r => r.views, render: r => count(r.views) },
    { key: 'uniq', label: t('traffic.columns.viewers'), num: true, sort: r => r.uniqueViewers, render: r => count(r.uniqueViewers) },
    { key: 'adds', label: t('traffic.columns.cartAdds'), num: true, sort: r => r.cartAdds, render: r => count(r.cartAdds) },
    { key: 'orders', label: t('traffic.columns.orders'), num: true, sort: r => r.orders, render: r => count(r.orders) },
    { key: 'units', label: t('traffic.columns.units'), num: true, sort: r => r.units, render: r => count(r.units) },
    { key: 'revenue', label: t('traffic.columns.revenue'), num: true, sort: r => r.revenue, render: r => money(r.revenue) },
    { key: 'v2c', label: t('traffic.columns.viewToCart'), num: true, sort: r => ratio(r.cartAdds, r.views) ?? -1, render: r => rateText(r.cartAdds, r.views) },
    { key: 'c2o', label: t('traffic.columns.cartToOrder'), num: true, sort: r => ratio(r.orders, r.cartAdds) ?? -1, render: r => rateText(r.orders, r.cartAdds) },
    { key: 'v2o', label: t('traffic.columns.viewToOrder'), num: true, sort: r => ratio(r.orders, r.views) ?? -1, render: r => rateText(r.orders, r.views) },
  ]

  return (
    <div className="space-y-5 max-md:space-y-4">
      <WidgetArea area="traffic.products.kpis">
        <Kpi label={t('traffic.kpi.productsViewed')} value={count(data.products.filter(p => p.views > 0).length)} />
        <Kpi label={t('traffic.kpi.productViews')} value={count(views)} />
        <Kpi label={t('traffic.columns.cartAdds')} value={count(adds)} sub={t('traffic.products.ofViews', { share: rateText(adds, views) })} />
        <Kpi label={t('traffic.kpi.productOrders')} value={count(orders)} sub={t('traffic.products.ofViews', { share: rateText(orders, views, 2) })} />
        <Kpi label={t('traffic.columns.revenue')} value={money(sum(p => p.revenue))} />
        <Kpi label={t('traffic.columns.units')} value={count(sum(p => p.units))} />
      </WidgetArea>

      <WidgetArea area="traffic.products.charts" kind="blocks" cols={2} className="grid grid-cols-1 lg:grid-cols-2 gap-5 max-md:gap-4">
        <Section title={t('traffic.sections.opportunities')}>
          <HBars
            color="rgba(249,115,22,0.6)"
            empty={t('traffic.products.noOpportunities')}
            rows={data.opportunities.map(p => ({ key: p.productId, label: name(p.productId, p.name), value: p.views, right: t('traffic.products.viewsOrders', { views: count(p.views), orders: count(p.orders) }) }))}
          />
        </Section>
        <Section title={t('traffic.sections.promote')}>
          <HBars
            color="rgba(34,197,94,0.6)"
            empty={t('traffic.products.noPromote')}
            rows={data.promote.map(p => ({ key: p.productId, label: name(p.productId, p.name), value: p.orders, right: t('traffic.products.rateOfViews', { share: rateText(p.orders, p.views), views: count(p.views) }) }))}
          />
        </Section>
        <Section title={t('traffic.sections.wishlisted')}>
          <HBars
            color="rgba(236,72,153,0.6)"
            empty={t('traffic.products.noWishlist')}
            rows={data.wishlisted.map(p => ({ key: p.productId, label: name(p.productId, p.name), value: p.count }))}
          />
        </Section>
        <Section title={t('traffic.sections.backInStock')}>
          <HBars
            color="rgba(59,130,246,0.6)"
            empty={t('traffic.products.noRestock')}
            rows={data.backInStock.map(p => ({ key: p.productId, label: name(p.productId, p.name), value: p.count }))}
          />
        </Section>
      </WidgetArea>

      <Section
        title={t('traffic.sections.allProducts')}
        action={<input className={`${inputCls} !w-56`} placeholder={t('traffic.products.search')} value={q} onChange={e => setQ(e.target.value)} aria-label={t('traffic.products.search')} />}
      >
        <Table rows={rows} cols={cols} rowKey={r => r.productId} empty={t(q ? 'traffic.products.noMatch' : 'traffic.products.noActivity')} />
      </Section>
      <Note>
        {t('traffic.products.note')}
      </Note>
    </div>
  )
}

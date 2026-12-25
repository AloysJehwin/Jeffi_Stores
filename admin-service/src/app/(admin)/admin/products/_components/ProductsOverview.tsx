'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { Formatters } from '@jeffi/i18n'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { ProductLink as PreviewLink } from '@/components/admin/product-preview/ProductPreview'
import type { FilterField } from '@jeffi/list-filters/client'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { PRODUCT_SEARCH } from '@/lib/filters/fields/products'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { AttentionList } from '@/components/admin/overview/kit'
import { Badge, Empty, Kpi, Section, Table, count, money, pct, when } from '@/components/admin/channels/ui'
import { delta, ratio } from '@/lib/overview/period'
import { Bars, OverviewFrame, withAp } from './catalog-overview'
import { PageInsights } from '@/components/admin/insights'
import { useProductsInsights } from './products-insights'
import ProductsOverviewLoading, { useIssues, type Issue } from './ProductsOverviewLoading'
import type { AttentionItem } from '@/components/admin/overview/kit'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface Stats {
  sales: number
  units: number
  orders: number
  productsSold: number
  views: number
  added: number
  priceChanges: number
  productsRepriced: number
  margin: number | null
}

interface ProductsOverviewData {
  bucket: 'day' | 'week' | 'month'
  health: Record<'total' | 'active' | 'inactive' | 'drafts' | 'complete' | Issue, number> & {
    samples: Record<Issue, { id: string; name: string; sales: number; views: number }[]>
  }
  current: Stats
  previousStats: Stats
  series: { bucket: string; sales: number; units: number; views: number }[]
  topSellers: {
    id: string
    name: string
    units: number
    sales: number
    prevSales: number
    views: number
    margin: number | null
  }[]
  mostViewed: { id: string; name: string; views: number; sessions: number; orders: number; units: number }[]
  neverSold: { total: number; items: { id: string; name: string; createdAt: string; views: number }[] }
  recentlyAdded: { id: string; name: string; isActive: boolean; createdAt: string; issues: Issue[] }[]
  priceChanges: {
    bulk: number
    manual: number
    increases: number
    decreases: number
    cleared: number
    avgChange: number | null
    recent: {
      id: string
      at: string
      productId: string | null
      name: string | null
      variant: string | null
      from: number | null
      to: number | null
      change: number | null
      bulk: boolean
    }[]
  }
  attention: AttentionItem[]
}

const ProductLink = ({ id, name }: { id: string | null; name: string | null }) => {
  const t = useTranslations('admin.commerce')
  return id ? (
    <PreviewLink productId={id} name={name} className="text-foreground hover:text-accent-500 break-words">
      {name || t('products.overview.unnamed')}
    </PreviewLink>
  ) : (
    <span className="text-foreground-muted">{name || t('products.overview.deleted')}</span>
  )
}

const bucketLabel = (f: Formatters, b: string, bucket: ProductsOverviewData['bucket']) =>
  bucket === 'month'
    ? f.date(b, { month: 'short', year: '2-digit' })
    : f.date(b, { day: 'numeric', month: 'short' })

/** Sales, views and catalogue health for the products the list's filters match. */
export default function ProductsOverview({ fields }: { fields: FilterField[] }) {
  const t = useTranslations('admin.commerce')
  const insights = useProductsInsights()
  const query = useFilterQuery(fields)
  const india = useStoreIsIndia()
  return (
    <OverviewFrame<ProductsOverviewData>
      endpoint="/api/admin/products/overview"
      query={query}
      actions={<PageInsights config={insights} />}
      skeleton={<ProductsOverviewLoading india={india} />}
      filters={
        <ListFilters entity="products" fields={fields} search={PRODUCT_SEARCH} period noun={t('products.page.title')} tab="overview" />
      }
    >
      {d => <Body d={d} />}
    </OverviewFrame>
  )
}

function Body({ d }: { d: ProductsOverviewData }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const region = useStoreConfig().region
  const cur = region?.currency
  const tz = region?.timeZone
  const india = useStoreIsIndia()
  const issues = useIssues(india)
  const known = (i: Issue) => issues.some(x => x.id === i)
  const canWrite = useCanWrite('products')
  const c = d.current
  const p = d.previousStats
  const h = d.health
  const complete = ratio(h.complete, h.active)
  return (
    <div className="space-y-4">
      <WidgetArea area="products.overview.kpis">
        <Kpi
          label={t('products.overview.productSales')}
          value={money(c.sales, 0, cur)}
          delta={delta(c.sales, p.sales)}
          sub={t('products.overview.paidOrders', { count: c.orders, shown: count(c.orders, cur) })}
          highlight
        />
        <Kpi
          label={t('products.overview.unitsSold')}
          value={count(c.units, cur)}
          delta={delta(c.units, p.units)}
          sub={t('products.overview.productsSold', { count: c.productsSold, shown: count(c.productsSold, cur) })}
        />
        <Kpi
          label={t('products.overview.productViews')}
          value={count(c.views, cur)}
          delta={delta(c.views, p.views)}
          sub={t('products.overview.viewsToOrders', { rate: pct(ratio(c.orders, c.views)) })}
        />
        <Kpi
          label={t('products.overview.grossMargin')}
          value={pct(c.margin)}
          sub={c.margin == null ? t('products.overview.addCostPrices') : india ? t('products.overview.costedLines') : t('products.abroad.costedLines')}
        />
        <Kpi
          label={t('products.overview.catalogueComplete')}
          value={pct(complete, 0)}
          sub={t('products.overview.completeOfActive', { complete: count(h.complete, cur), active: count(h.active, cur) })}
        />
        <Kpi
          label={t('products.overview.repriced')}
          value={count(c.productsRepriced, cur)}
          delta={delta(c.productsRepriced, p.productsRepriced)}
          sub={t('products.overview.addedCount', { shown: count(c.added, cur) })}
        />
      </WidgetArea>

      <WidgetArea area="products.overview.attention" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AttentionList items={withAp(d.attention)} />
        <Section title={t('products.overview.productSales')}>
          {d.series.some(s => s.sales > 0) ? (
            <Bars
              rows={d.series}
              value={s => s.sales}
              label={s => bucketLabel(f, s.bucket, d.bucket)}
              format={v => money(v, 0, cur)}
            />
          ) : (
            <Empty msg={t('products.overview.noProductSales')} />
          )}
        </Section>
      </WidgetArea>

      <div id="health">
        <WidgetArea area="products.overview.health" kind="blocks" cols={1}>
        <Section title={t('products.overview.catalogueHealth')}>
          <div className="flex flex-wrap gap-2 mb-4 text-xs text-foreground-muted">
            <Badge tone="green">{t('products.overview.activeCount', { shown: count(h.active, cur) })}</Badge>
            <Badge>{t('products.overview.inactiveCount', { shown: count(h.inactive, cur) })}</Badge>
            {h.drafts > 0 && <Badge tone="blue">{t('products.overview.draftCount', { count: h.drafts, shown: count(h.drafts, cur) })}</Badge>}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {issues.map(i => (
              <div key={i.id} data-list-card="" className="min-w-0 rounded-lg border border-border-default bg-surface p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="text-xs text-foreground-muted">{i.label}</p>
                  <p
                    className={`text-lg font-bold tabular-nums ${h[i.id] ? 'text-foreground' : 'text-green-600 dark:text-green-400'}`}
                  >
                    {count(h[i.id], cur)}
                  </p>
                </div>
                <p className="text-[11px] text-foreground-muted">{t('products.overview.ofActive', { rate: pct(ratio(h[i.id], h.active)) })}</p>
                {h.samples[i.id]?.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs">
                    {h.samples[i.id].map(s => (
                      <li key={s.id} className="truncate" title={s.name}>
                        <Link
                          href={ap(`/admin/products/${s.id}${canWrite ? '/edit' : ''}`)}
                          className="text-foreground-secondary hover:text-accent-500"
                        >
                          {s.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </Section>
        </WidgetArea>
      </div>

      <WidgetArea area="products.overview.top" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={t('products.overview.topSellers')}>
          <Table
            rows={d.topSellers}
            rowKey={r => r.id}
            empty={t('products.overview.noSales')}
            cols={[
              { key: 'name', label: t('products.columns.product'), wrap: true, render: r => <ProductLink id={r.id} name={r.name} /> },
              { key: 'units', label: t('products.overview.units'), num: true, hideUnder: 'md', render: r => count(r.units, cur), sort: r => r.units },
              { key: 'sales', label: t('products.overview.sales'), num: true, render: r => money(r.sales, 0, cur), sort: r => r.sales },
              {
                key: 'chg',
                label: t('products.overview.vsPrev'),
                num: true,
                hideUnder: 'sm',
                render: r => pct(delta(r.sales, r.prevSales), 0),
                sort: r => delta(r.sales, r.prevSales) ?? 0,
              },
              { key: 'margin', label: t('products.overview.margin'), num: true, hideUnder: 'md', render: r => pct(r.margin, 0) },
            ]}
          />
        </Section>
        <Section title={t('products.overview.mostViewed')}>
          <Table
            rows={d.mostViewed}
            rowKey={r => r.id}
            empty={t('products.overview.noViews')}
            cols={[
              { key: 'name', label: t('products.columns.product'), wrap: true, render: r => <ProductLink id={r.id} name={r.name} /> },
              { key: 'views', label: t('products.overview.views'), num: true, render: r => count(r.views, cur), sort: r => r.views },
              { key: 'orders', label: t('products.overview.orders'), num: true, hideUnder: 'md', render: r => count(r.orders, cur), sort: r => r.orders },
              {
                key: 'conv',
                label: t('products.overview.viewToOrder'),
                num: true,
                render: r => pct(ratio(r.orders, r.views)),
                sort: r => ratio(r.orders, r.views) ?? 0,
              },
            ]}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="products.overview.lists" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div id="never-sold">
          <Section title={t('products.overview.neverSoldCount', { shown: count(d.neverSold.total, cur) })}>
            <p className="text-xs text-foreground-muted mb-2">
              {t('products.overview.neverSoldHint')}
            </p>
            <Table
              rows={d.neverSold.items}
              rowKey={r => r.id}
              empty={t('products.overview.allSold')}
              cols={[
                { key: 'name', label: t('products.columns.product'), wrap: true, render: r => <ProductLink id={r.id} name={r.name} /> },
                { key: 'views', label: t('products.overview.views'), num: true, render: r => count(r.views, cur) },
                { key: 'added', label: t('products.overview.listed'), hideUnder: 'sm', render: r => when(r.createdAt, tz) },
              ]}
            />
          </Section>
        </div>
        <Section title={t('products.overview.recentlyAdded')}>
          <Table
            rows={d.recentlyAdded}
            rowKey={r => r.id}
            empty={t('products.overview.noneAdded')}
            cols={[
              { key: 'name', label: t('products.columns.product'), wrap: true, render: r => <ProductLink id={r.id} name={r.name} /> },
              {
                key: 'state',
                label: t('products.columns.status'),
                render: r => (
                  <div className="flex flex-wrap gap-1">
                    {!r.isActive && <Badge>{tc('status.inactive')}</Badge>}
                    {r.issues.filter(known).length === 0 ? (
                      <Badge tone="green">{t('products.overview.complete')}</Badge>
                    ) : (
                      r.issues.filter(known).map(i => (
                        <Badge key={i} tone="amber">
                          {issues.find(x => x.id === i)?.label}
                        </Badge>
                      ))
                    )}
                  </div>
                ),
              },
              { key: 'added', label: t('products.overview.added'), hideUnder: 'sm', render: r => when(r.createdAt, tz) },
            ]}
          />
        </Section>
      </WidgetArea>

      <WidgetArea area="products.overview.prices" kind="blocks" cols={1}>
      <Section title={t('products.overview.priceChanges')}>
        <div className="flex flex-wrap gap-2 mb-3 text-xs">
          <Badge tone="blue">{t('products.overview.manualCount', { shown: count(d.priceChanges.manual, cur) })}</Badge>
          <Badge tone="blue">{t('products.overview.bulkCount', { shown: count(d.priceChanges.bulk, cur) })}</Badge>
          <Badge tone="amber">{t('products.overview.upCount', { shown: count(d.priceChanges.increases, cur) })}</Badge>
          <Badge tone="green">{t('products.overview.downCount', { shown: count(d.priceChanges.decreases, cur) })}</Badge>
          {d.priceChanges.cleared > 0 && <Badge tone="red">{t('products.overview.zeroCount', { shown: count(d.priceChanges.cleared, cur) })}</Badge>}
          <span className="text-foreground-muted self-center">{t('products.overview.averageChange', { rate: pct(d.priceChanges.avgChange) })}</span>
        </div>
        <Table
          rows={d.priceChanges.recent}
          rowKey={r => r.id}
          empty={t('products.overview.noPriceChanges')}
          cols={[
            {
              key: 'name',
              label: t('products.columns.product'),
              wrap: true,
              render: r => (
                <span>
                  <ProductLink id={r.productId} name={r.name} />
                  {r.variant && <span className="text-foreground-muted"> / {r.variant}</span>}
                </span>
              ),
            },
            { key: 'from', label: t('products.overview.from'), num: true, render: r => money(r.from, 2, cur) },
            { key: 'to', label: t('products.overview.to'), num: true, render: r => money(r.to, 2, cur) },
            { key: 'chg', label: t('products.overview.change'), num: true, render: r => pct(r.change) },
            {
              key: 'src',
              label: t('products.overview.source'),
              hideUnder: 'lg',
              render: r => <Badge tone={r.bulk ? 'blue' : 'muted'}>{r.bulk ? t('products.overview.bulkSource') : t('products.overview.manualSource')}</Badge>,
            },
            { key: 'at', label: t('products.overview.when'), render: r => when(r.at, tz) },
          ]}
        />
      </Section>
      </WidgetArea>
    </div>
  )
}

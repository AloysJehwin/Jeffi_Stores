'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { Kpi, Section, Table, pct } from '@/components/admin/channels/ui'
import { delta } from '@/lib/overview/period'
import type { AttentionItem } from '@/components/admin/overview/kit'
import { ListFilters, useFilterQuery } from '@/components/admin/kit'
import { BRAND_ALIASES, BRAND_FIELDS, BRAND_SEARCH } from '@/lib/filters/fields/brands'
import { CATEGORY_ALIASES, CATEGORY_FIELDS, CATEGORY_SEARCH } from '@/lib/filters/fields/categories'
import { OverviewTab } from '../../products/_components/catalog-overview'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import { LoadingOverviewBody, LoadingTableCard } from '../../products/_components/loading-parts'
import { useStoreKpiFormats } from '@admin/app/(admin)/admin/_insights/kpi-format'

const LISTS = {
  category: { entity: 'categories', fields: CATEGORY_FIELDS, aliases: CATEGORY_ALIASES, search: CATEGORY_SEARCH },
  brand: { entity: 'brands', fields: BRAND_FIELDS, aliases: BRAND_ALIASES, search: BRAND_SEARCH },
} as const

interface GroupRow {
  id: string
  name: string
  parentName: string | null
  activeProducts: number
  stockValue: number
  sales: number
  prevSales: number
  units: number
  margin: number | null
}

interface GroupOverviewData {
  totals: {
    groups: number
    active: number
    products: number
    stockValue: number
    sales: number
    prevSales: number
    empty: number
    unused: number
    unassigned: number
  }
  top: GroupRow[]
  attention: AttentionItem[]
}

/** Overview tab for the categories and brands pages. */
export default function GroupOverview({ dim }: { dim: 'category' | 'brand' }) {
  const { money, count } = useStoreKpiFormats()
  const t = useTranslations('admin.commerce')
  const base = dim === 'category' ? '/admin/categories' : '/admin/brands'
  const plural = dim === 'category' ? t('categories.title') : t('brands.title')
  const column = dim === 'category' ? t('categories.labels.category') : t('brands.labels.brand')
  const activeLabel = dim === 'category' ? t('categories.overview.activeGroups') : t('brands.overview.activeGroups')
  const topTitle = dim === 'category' ? t('categories.overview.topBySales') : t('brands.overview.topBySales')
  const list = LISTS[dim]
  // KPIs and tables follow the list's filters; the PeriodBar owns from / to.
  const query = useFilterQuery(list.fields, { aliases: list.aliases, omit: ['from', 'to'] })
  return (
    <OverviewTab<GroupOverviewData>
      endpoint={`/api${base}/overview`}
      query={query}
      skeleton={
        <LoadingOverviewBody
          kpis={[activeLabel, t('categories.overview.activeProducts'), t('categories.overview.stockValue'), t('categories.overview.sales'), t('categories.overview.empty'), t('categories.overview.unused')]}
          panel={
            <LoadingTableCard
              title={topTitle}
              columns={[column, t('categories.labels.products'), t('categories.overview.stock'), t('categories.overview.sales'), t('categories.overview.vsPrev'), t('categories.overview.margin')]}
            />
          }
        />
      }
      filters={
        <ListFilters
          entity={list.entity}
          fields={list.fields}
          aliases={list.aliases}
          search={list.search}
          noun={plural}
          tab="overview"
          period
        />
      }
      kpis={d => (
        <WidgetArea area={dim === 'category' ? 'categories.overview.cards' : 'brands.overview.cards'}>
          <Kpi
            label={activeLabel}
            value={count(d.totals.active)}
            sub={t('categories.overview.inTotal', { count: count(d.totals.groups) })}
          />
          <Kpi
            label={t('categories.overview.activeProducts')}
            value={count(d.totals.products)}
            sub={d.totals.unassigned ? (dim === 'category' ? t('categories.overview.unassigned', { count: count(d.totals.unassigned) }) : t('brands.overview.unassigned', { count: count(d.totals.unassigned) })) : undefined}
          />
          <Kpi label={t('categories.overview.stockValue')} value={money(d.totals.stockValue)} sub={t('categories.overview.atCost')} />
          <Kpi
            label={t('categories.overview.sales')}
            value={money(d.totals.sales)}
            delta={delta(d.totals.sales, d.totals.prevSales)}
            highlight
          />
          <Kpi label={t('categories.overview.empty')} value={count(d.totals.empty)} sub={t('categories.overview.noProducts')} />
          <Kpi label={t('categories.overview.unused')} value={count(d.totals.unused)} sub={t('categories.overview.noSale')} />
        </WidgetArea>
      )}
      extra={d => (
        <Section title={topTitle}>
          <Table
            rows={d.top}
            rowKey={r => r.id}
            empty={t('categories.overview.noData')}
            cols={[
              {
                key: 'name',
                wrap: true,
                label: column,
                render: r => (
                  <Link href={ap(`${base}/${r.id}/view`)} className="text-foreground hover:text-accent-500">
                    {r.name}
                    {r.parentName && <span className="text-foreground-muted text-xs"> {t('categories.overview.inParent', { name: r.parentName })}</span>}
                  </Link>
                ),
              },
              {
                key: 'products',
                label: t('categories.labels.products'),
                num: true,
                hideUnder: 'md',
                render: r => count(r.activeProducts),
                sort: r => r.activeProducts,
              },
              { key: 'stock', label: t('categories.overview.stock'), num: true, hideUnder: 'sm', render: r => money(r.stockValue), sort: r => r.stockValue },
              { key: 'sales', label: t('categories.overview.sales'), num: true, render: r => money(r.sales), sort: r => r.sales },
              { key: 'chg', label: t('categories.overview.vsPrev'), num: true, hideUnder: 'sm', render: r => pct(delta(r.sales, r.prevSales), 0) },
              { key: 'margin', label: t('categories.overview.margin'), num: true, hideUnder: 'sm', render: r => pct(r.margin, 0) },
            ]}
          />
        </Section>
      )}
    />
  )
}

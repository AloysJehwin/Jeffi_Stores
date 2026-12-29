import { Suspense } from 'react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { ScanLine } from 'lucide-react'
import { RequireScope } from '@/contexts/AdminScopesContext'
import { canonicalQuery, filterScope, normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { pageUrls } from '@/lib/admin/page-urls'
import { requireListAccess } from '@/lib/admin/list-access'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { getOrdersSummary, getRevenueTrendBySource, queryOrders } from '@/lib/queries'
import { ORDERS_ENTITY } from '@/lib/filters/entities/orders'
import { ORDER_ALIASES, ORDER_FIELDS, ORDER_SEARCH } from '@/lib/filters/fields/orders'
import { listCardProps } from '@/lib/filters/card-filters'
import { istToday } from '@/lib/overview/period'
import { regionFields } from '@/lib/filters/region'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { MARKETPLACE_SOURCES } from '@/lib/marketplace/sources'
import RevenueTrendChart from '@/components/admin/RevenueTrendChart'
import { Kpi, ListFilters, PageBody, PageHeader, PrimarySlot, SplitRow, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { LoadingChart, LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import OrdersTable from './_components/OrdersTable'
import BulkOrderMailButton from './_components/BulkOrderMailButton'
import OrdersOverview from './_components/OrdersOverview'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const PAGE_SIZE = 25

type SP = { [key: string]: string | string[] | undefined }
function sp(resolvedSearchParams: SP, key: string) {
  const v = resolvedSearchParams[key]
  return Array.isArray(v) ? v[0] : v
}

/** KPIs over every order the filters match; the trend keeps its own window. */
async function OrdersStats({ q }: { q: FilterQuery }) {
  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  const [f, region] = await Promise.all([getStoreFormatters(), getStoreRegion()])
  const ctx = (await ORDERS_ENTITY.context?.(q)) ?? {}
  const [summary, revenueTrend] = await Promise.all([
    getOrdersSummary(q, ctx),
    getRevenueTrendBySource('12m', filterScope(ORDERS_ENTITY, q, { omit: ['created'], ctx })),
  ])

  // India keeps its "Rs." figure; abroad the store's currency.
  const money = (v: number) => (region.isIndia ? `Rs. ${f.number(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : f.money(v))
  // Changed cards: the order date as the period, the other filters in use as the catalogue's or by name.
  const fields = regionFields(ORDER_FIELDS, region)
  const cards = listCardProps('orders', fields, q, { date: fields.find(x => x.key === 'created'), search: { param: ORDER_SEARCH.param, label: tc('actions.search') } })
  // The trend keeps its own twelve months (from the first of the month eleven back), and so do its changed cards.
  const today = istToday(new Date(), region.timeZone)
  const [y, m] = today.split('-').map(Number)
  const trend = { from: new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 10), to: today }
  return (
    <SplitRow
      at="xl"
      narrowFirst
      className="animate-fade-in"
      narrow={
        <WidgetArea area="orders.list.kpis" {...cards} className="grid grid-cols-2 auto-rows-fr gap-3">
          <div className="col-span-2 grid">
            <Kpi label={t('orders.kpi.totalRevenue')} value={money(summary.paidRevenue)} sub={t('orders.kpi.paidOrders')} highlight />
          </div>
          <Kpi label={t('orders.kpi.total')} value={f.number(summary.total)} />
          <Kpi label={tc('status.pending')} value={f.number(summary.pending)} />
          <Kpi label={tc('status.processing')} value={f.number(summary.processing)} />
          <Kpi label={tc('status.completed')} value={f.number(summary.completed)} />
        </WidgetArea>
      }
      wide={
        <WidgetArea area="orders.list.trend" kind="blocks" cols={1} {...cards} period={trend} className="xl:flex xl:flex-col xl:[&>*]:flex-1">
          <RevenueTrendChart data={revenueTrend} query={canonicalQuery(q, ORDER_FIELDS, { omit: ['from', 'to'] })} />
        </WidgetArea>
      }
    />
  )
}

async function OrdersListContent({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const host = await getHost()
  const page = Math.max(1, parseInt(sp(resolvedSearchParams, 'page') || '1', 10))
  const sort = sp(resolvedSearchParams, 'sort')
  const dir = sp(resolvedSearchParams, 'dir') as 'asc' | 'desc' | undefined

  const { orders, total } = await queryOrders(normalizeQuery(ORDERS_ENTITY, resolvedSearchParams), { page, limit: PAGE_SIZE, sort, dir })
  // Captures only serializable values: the server encrypts them into the action's reference.
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/orders')
    const res = await queryOrders(normalizeQuery(ORDERS_ENTITY, resolvedSearchParams), { page: p, limit: PAGE_SIZE, sort, dir })
    return { rows: res.orders ?? [], total: res.total }
  }

  // Clone every param except `page` so advancing a page never drops ?tab=list or any filter.
  const listParams = (p: number) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(resolvedSearchParams)) {
      if (k !== 'page' && typeof v === 'string' && v) params.set(k, v)
    }
    if (p > 1) params.set('page', String(p))
    return params.toString()
  }
  const buildUrl = (p: number) => ap(`/admin/orders${listParams(p) ? `?${listParams(p)}` : ''}`, host)
  const currentListUrl = `/admin/orders${listParams(page) ? `?${listParams(page)}` : ''}`

  return <OrdersTable orders={orders ?? []} total={total} page={page} pageSize={PAGE_SIZE} backUrl={currentListUrl} pageUrls={pageUrls(buildUrl)} loadPage={loadPage} />
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const resolved = await searchParams
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  // The old Marketplace tab: every marketplace order now lives in All orders, filtered by source.
  if (sp(resolved, 'tab') === 'marketplace') redirect(ap(`/admin/orders?${new URLSearchParams({ tab: 'list', source: MARKETPLACE_SOURCES.join('|') })}`, host))
  const tab = isListUrl(resolved, ORDER_FIELDS, { aliases: ORDER_ALIASES }) ? 'list' : 'overview'
  const href = (id: string) => ap(tabHref('/admin/orders', id, resolved, ORDER_FIELDS, { aliases: ORDER_ALIASES }), host)

  return (
    <PageBody>
      <PageHeader
        title={t('orders.page.title')}
        description={t('orders.page.description')}
        actions={
          // Phones only: packing-slip QR codes move an order on. The main action there, so it keeps the primary slot.
          <PrimarySlot>
            <RequireScope scope="quick_scan:read">
              <Link
                href={ap('/admin/scan', host)}
                aria-label={t('orders.page.scanPackingSlip')}
                title={t('orders.page.scanPackingSlip')}
                className="control-md control-icon border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground md:hidden"
              >
                <ScanLine className="h-4 w-4" aria-hidden />
              </Link>
            </RequireScope>
          </PrimarySlot>
        }
      />

      <TabActionsHost keepLine={tab === 'list'}>
        <div data-tour="orders.tabs">
          <TabLinks
            tabs={[
              { id: 'overview', label: t('orders.tabs.overview'), href: href('overview') },
              { id: 'list', label: t('orders.tabs.all'), href: href('list') },
            ]}
            value={tab}
          />
        </div>

        {tab === 'overview' ? (
          <div data-tour="orders.overview">
            <Suspense fallback={null}>
              <OrdersOverview />
            </Suspense>
          </div>
        ) : (
          <OrdersList resolved={resolved} />
        )}
      </TabActionsHost>
    </PageBody>
  )
}

function OrdersList({ resolved }: { resolved: SP }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const q = normalizeQuery(ORDERS_ENTITY, resolved)
  return (
    <>
      <Suspense
        key={JSON.stringify(q)}
        fallback={
          <SplitRow
            at="xl"
            narrowFirst
            narrow={<LoadingKpis labels={[t('orders.kpi.totalRevenue'), t('orders.kpi.total'), tc('status.pending'), tc('status.processing'), tc('status.completed')]} />}
            wide={<LoadingChart title={t('orders.page.revenueTrend')} />}
          />
        }
      >
        <OrdersStats q={q} />
      </Suspense>

      <div data-tour="orders.filters">
        <ListFilters entity="orders" fields={ORDER_FIELDS} aliases={ORDER_ALIASES} search={ORDER_SEARCH} noun={t('orders.page.noun')} tab="list" exportable>
          <BulkOrderMailButton fields={ORDER_FIELDS} search={ORDER_SEARCH.param} />
        </ListFilters>
      </div>

      <OrdersListSection resolvedSearchParams={resolved} />
    </>
  )
}

// Keys the table Suspense on the query string so filter/pagination changes re-trigger the shimmer
// while the stats + filters above stay mounted.
function OrdersListSection({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const t = useTranslations('admin.commerce')
  const key = listKey(resolvedSearchParams)
  const columns = [
    t('orders.columns.orderId'),
    t('orders.columns.source'),
    t('orders.columns.customer'),
    t('orders.columns.date'),
    t('orders.columns.edd'),
    t('orders.columns.total'),
    t('orders.columns.payment'),
    t('orders.columns.status'),
  ]
  return (
    <Suspense key={key} fallback={<LoadingTable columns={columns} numeric={[t('orders.columns.total')]} />}>
      <div data-tour="orders.table">
        <OrdersListContent resolvedSearchParams={resolvedSearchParams} />
      </div>
    </Suspense>
  )
}

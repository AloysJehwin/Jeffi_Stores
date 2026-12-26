import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { formatNumber } from '@jeffi/i18n'
import { canonicalQuery, filterScope, normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { getCustomerChannelMix, getCustomerSegments, getCustomersSummary, queryCustomers } from '@/lib/queries'
import { CUSTOMERS_ENTITY } from '@/lib/filters/entities/customers'
import { CUSTOMER_FIELDS, CUSTOMER_SEARCH } from '@/lib/filters/fields/customers'
import CustomersTable from './_components/CustomersTable'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { Kpi, ListFilters, PageBody, PageHeader, TabActionsHost } from '@/components/admin/kit'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import CustomerEngagementChart from '@/components/admin/CustomerEngagementChart'
import CustomersOverview from './_components/CustomersOverview'
import OverviewTabs from '../coupons/_components/OverviewTabs'
import { requireListAccess } from '@/lib/admin/list-access'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

/** KPIs and the engagement chart over every customer the filters match. */
async function CustomersStats({ q }: { q: FilterQuery }) {
  const t = await getTranslations('admin.customers')
  const scope = filterScope(CUSTOMERS_ENTITY, q)
  const [stats, segments, channelMix] = await Promise.all([
    getCustomersSummary(q),
    getCustomerSegments(scope),
    getCustomerChannelMix(scope),
  ])

  return (
    <div className="animate-fade-in space-y-4">
      <WidgetArea area="customers.list.kpis">
        <Kpi label={t('customers.list.total')} value={formatNumber(stats.total)} highlight />
        <Kpi label={t('customers.status.active')} value={formatNumber(stats.active)} />
        <Kpi label={t('customers.status.inactive')} value={formatNumber(stats.inactive)} />
        <Kpi label={t('customers.status.flagged')} value={formatNumber(stats.flagged)} />
      </WidgetArea>
      <WidgetArea area="customers.list.engagement" kind="blocks" cols={1}>
        <CustomerEngagementChart segments={segments} channelMix={channelMix} customers={stats.total} />
      </WidgetArea>
    </div>
  )
}

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const t = await getTranslations('admin.customers')
  const sp = await searchParams
  const tab = isListUrl(sp, CUSTOMER_FIELDS) ? 'list' : 'overview'
  const host = await getHost()
  const href = (id: string) => ap(tabHref('/admin/customers', id, sp, CUSTOMER_FIELDS), host)
  const q = normalizeQuery(CUSTOMERS_ENTITY, sp)
  return (
    <PageBody>
      <PageHeader title={t('customers.title')} description={t('customers.description')} />

      <TabActionsHost keepLine={tab === 'list'}>
      <div data-tour="customers.tabs">
      <OverviewTabs
        basePath={ap('/admin/customers', host)}
        active={tab}
        sp={sp}
        listLabel={t('customers.title')}
        hrefs={{ overview: href('overview'), list: href('list') }}
      />
      </div>

      {tab === 'overview' ? (
        <div data-tour="customers.overview">
        <Suspense fallback={null}>
          <CustomersOverview />
        </Suspense>
        </div>
      ) : (
        <>
          <Suspense key={JSON.stringify(q)} fallback={<KpiRowSkeleton />}>
            <CustomersStats q={q} />
          </Suspense>

          <div data-tour="customers.filters">
          <ListFilters
            entity="customers"
            fields={CUSTOMER_FIELDS}
            search={CUSTOMER_SEARCH}
            noun={t('customers.title')}
            tab="list"
            exportable
          />
          </div>

          <div data-tour="customers.table">
          <CustomersListSection resolvedSearchParams={sp} />
          </div>
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}

function KpiRowSkeleton() {
  const t = useTranslations('admin.customers')
  return <LoadingKpis labels={[t('customers.list.total'), t('customers.status.active'), t('customers.status.inactive'), t('customers.status.flagged')]} />
}

// Keys the table Suspense on the query string so filter/pagination changes re-trigger the shimmer
// while the stats + filters above stay mounted.
function CustomersListSection({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const t = useTranslations('admin.customers')
  const key = listKey(resolvedSearchParams)
  const columns = (['name', 'email', 'phone', 'joined', 'orders', 'health', 'status'] as const).map(f => t(`customers.field.${f}`))
  return (
    <Suspense key={key} fallback={<LoadingTable columns={columns} numeric={[t('customers.field.orders')]} />}>
      <CustomersListContent resolvedSearchParams={resolvedSearchParams} />
    </Suspense>
  )
}

async function CustomersListContent({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const page = Math.max(1, parseInt(resolvedSearchParams.page || '1', 10))
  const sort = resolvedSearchParams.sort
  const dir = resolvedSearchParams.dir as 'asc' | 'desc' | undefined
  const q = normalizeQuery(CUSTOMERS_ENTITY, resolvedSearchParams)

  const { customers, total } = await queryCustomers(q, { page, limit: PAGE_SIZE, sort, dir })
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/customers')
    const res = await queryCustomers(normalizeQuery(CUSTOMERS_ENTITY, resolvedSearchParams), { page: p, limit: PAGE_SIZE, sort, dir })
    return { rows: res.customers ?? [], total: res.total }
  }

  const currentListUrl = (() => {
    const params = new URLSearchParams(`tab=list&${canonicalQuery(q, CUSTOMER_FIELDS)}`)
    if (sort) params.set('sort', sort)
    if (dir) params.set('dir', dir)
    if (page > 1) params.set('page', String(page))
    return `/admin/customers?${params}`
  })()

  return (
    <CustomersTable
      customers={customers ?? []}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      query={{ ...q, sort, dir }}
      backUrl={currentListUrl}
      loadPage={loadPage}
    />
  )
}

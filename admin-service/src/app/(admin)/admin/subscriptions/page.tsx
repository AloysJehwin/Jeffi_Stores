import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { getLocale, getTranslations } from 'next-intl/server'
import { filterScope, normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { isListUrl } from '@/lib/admin/filter-url'
import { Kpi, ListFilters, PageBody, PageHeader, TabActionsHost } from '@/components/admin/kit'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import { getAdminSubscriptionStats, queryAdminSubscriptions } from '@/lib/queries/subscriptions'
import { SUBSCRIPTIONS_ENTITY } from '@/lib/filters/entities/subscriptions'
import { SUBSCRIPTION_FIELDS, SUBSCRIPTION_SEARCH } from '@/lib/filters/fields/subscriptions'
import { formatters } from './_status'
import SubscriptionsTable from './_components/SubscriptionsTable'
import SubscriptionsTabBar from './_components/SubscriptionsTabBar'
import SubscriptionsOverview from './_components/SubscriptionsOverview'
import SubscriptionsOverviewSkeleton from './_components/SubscriptionsOverviewSkeleton'
import { requireListAccess } from '@/lib/admin/list-access'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'
export const revalidate = 0

type SP = { [key: string]: string | undefined }

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  // A link carrying any list param (without ?tab) opens the list.
  const tab = isListUrl(sp, SUBSCRIPTION_FIELDS) ? 'list' : 'overview'
  const q = normalizeQuery(SUBSCRIPTIONS_ENTITY, sp)
  const t = await getTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader title={t('subscriptions.title')} description={t('subscriptions.description')} />

      <TabActionsHost keepLine={tab === 'list'}>
      <SubscriptionsTabBar value={tab} />

      {tab === 'overview' ? (
        <div data-tour="subscriptions.overview">
          <Suspense fallback={<SubscriptionsOverviewSkeleton />}>
            <SubscriptionsOverview />
          </Suspense>
        </div>
      ) : (
        <>
          <Suspense
            key={JSON.stringify(q)}
            fallback={<LoadingKpis labels={[t('subscriptions.status.active'), t('subscriptions.status.paused'), t('subscriptions.status.halted'), t('subscriptions.status.cancelled'), 'MRR']} />}
          >
            <SubscriptionStats q={q} />
          </Suspense>

          <div data-tour="subscriptions.filters">
            <ListFilters
              entity="subscriptions"
              fields={SUBSCRIPTION_FIELDS}
              search={SUBSCRIPTION_SEARCH}
              noun={t('subscriptions.title')}
              tab="list"
              exportable
            />
          </div>

          <SubscriptionsListSection sp={sp} />
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}

/** KPIs over every subscription the filters match. */
async function SubscriptionStats({ q }: { q: FilterQuery }) {
  const s = await getAdminSubscriptionStats(filterScope(SUBSCRIPTIONS_ENTITY, q).and(1))
  const t = await getTranslations('admin.commerce')
  const { inr } = formatters(await getLocale())
  return (
    <div className="animate-fade-in" data-tour="subscriptions.kpis">
      <WidgetArea area="subscriptions.list.kpis">
        <Kpi label={t('subscriptions.status.active')} value={String(s.active)} highlight />
        <Kpi label={t('subscriptions.status.paused')} value={String(s.paused)} />
        <Kpi label={t('subscriptions.status.halted')} value={String(s.halted)} />
        <Kpi label={t('subscriptions.status.cancelled')} value={String(s.cancelled)} />
        <Kpi label="MRR" value={inr(s.mrr)} />
      </WidgetArea>
    </div>
  )
}

function SubscriptionsListSection({ sp }: { sp: SP }) {
  const t = useTranslations('admin.commerce')
  const columns = [t('subscriptions.cols.customer'), t('subscriptions.cols.product'), t('subscriptions.cols.plan'), t('subscriptions.cols.perCycle'), t('subscriptions.cols.cycle'), t('subscriptions.cols.nextCharge'), t('subscriptions.cols.status')]
  return (
    <Suspense key={listKey(sp)} fallback={<LoadingTable columns={columns} numeric={[t('subscriptions.cols.perCycle')]} />}>
      <SubscriptionsListContent sp={sp} />
    </Suspense>
  )
}

async function SubscriptionsListContent({ sp }: { sp: SP }) {
  const page = Math.max(1, parseInt(sp.page || '1', 10) || 1)
  const { items, total, pageSize } = await queryAdminSubscriptions(normalizeQuery(SUBSCRIPTIONS_ENTITY, sp), page, { get: k => sp[k] ?? null })
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/subscriptions')
    const res = await queryAdminSubscriptions(normalizeQuery(SUBSCRIPTIONS_ENTITY, sp), p, { get: k => sp[k] ?? null })
    return { rows: res.items, total: res.total }
  }
  return (
    <div data-tour="subscriptions.table">
      <SubscriptionsTable
        loadPage={loadPage}
        items={items}
        total={total}
        page={page}
        pageSize={pageSize}
        status={sp.status}
        search={sp.search}
      />
    </div>
  )
}

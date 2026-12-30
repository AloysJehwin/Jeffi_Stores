import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { canonicalQuery, normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { Plus } from 'lucide-react'
import { TabAction } from '@/components/admin/channels/ui'
import { headers } from 'next/headers'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { hasScope } from '@/lib/auth/scopes'
import { getCouponsSummary, queryCoupons } from '@/lib/queries/coupons'
import { COUPONS_ENTITY } from '@/lib/filters/entities/coupons'
import { COUPON_ALIASES, COUPON_FIELDS, COUPON_SEARCH } from '@/lib/filters/fields/coupons'
import CouponsTable, { type CouponRow } from './_components/CouponsTable'
import { Kpi, ListFilters, PageBody, PageHeader, TabActionsHost } from '@/components/admin/kit'
import OverviewTabs from './_components/OverviewTabs'
import CouponsOverview from './_components/CouponsOverview'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import { requireListAccess } from '@/lib/admin/list-access'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

export default async function CouponsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const tab = sp.tab === 'drafts' ? 'drafts' : isListUrl(sp, COUPON_FIELDS, { aliases: COUPON_ALIASES }) ? 'list' : 'overview'
  const host = await getHost()
  const href = (t: string) => ap(tabHref('/admin/coupons', t, sp, COUPON_FIELDS, { aliases: COUPON_ALIASES }), host)
  const q = normalizeQuery(COUPONS_ENTITY, sp)
  const t = await getTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader title={t('coupons.title')} description={t('coupons.description')} />

      <TabActionsHost keepLine={tab === 'list'}>
      <div data-tour="coupons.tabs">
      <OverviewTabs
        basePath={ap('/admin/coupons', host)}
        active={tab}
        sp={sp}
        listLabel={t('coupons.title')}
        hrefs={{ overview: href('overview'), list: href('list'), drafts: href('drafts') }}
        draftsLabel={<DraftsTabLabel type="coupon" />}
        actions={
          <Suspense fallback={null}>
            <AddCouponButton />
          </Suspense>
        }
      />
      </div>

      {tab === 'overview' ? (
        <div data-tour="coupons.overview">
        <Suspense fallback={null}>
          <CouponsOverview />
        </Suspense>
        </div>
      ) : tab === 'drafts' ? (
        <PageDrafts type="coupon" />
      ) : (
        <>
          <Suspense key={JSON.stringify(q)} fallback={<LoadingKpis labels={[t('coupons.page.total'), t('coupons.page.active'), t('coupons.page.expired'), t('coupons.page.fromCampaigns')]} />}>
            <CouponsStats q={q} />
          </Suspense>

          <div data-tour="coupons.filters">
          <ListFilters
            entity="coupons"
            fields={COUPON_FIELDS}
            aliases={COUPON_ALIASES}
            search={COUPON_SEARCH}
            noun={t('coupons.title')}
            tab="list"
            exportable
          />
          </div>

          <div data-tour="coupons.table">
          <CouponsListSection resolvedSearchParams={sp} />
          </div>
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}


async function AddCouponButton() {
  const host = await getHost()
  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'coupons:write')
  if (!canWrite) return null
  const t = await getTranslations('admin.commerce')
  return <TabAction href={ap('/admin/coupons/add', host)} icon={<Plus className="w-4 h-4" />} label={t('coupons.page.addNew')} tour="coupons.add" />
}

/** KPIs over every coupon the filters match (not just the page shown). */
async function CouponsStats({ q }: { q: FilterQuery }) {
  const summary = await getCouponsSummary(q)

  const { total: totalCoupons, active: activeCoupons, expired: expiredCoupons, campaign: campaignCoupons } = summary
  const t = await getTranslations('admin.commerce')
  const f = await getStoreFormatters()

  return (
    <div className="animate-fade-in space-y-4">
      <WidgetArea area="coupons.list.kpis">
        <Kpi label={t('coupons.page.total')} value={f.number(totalCoupons)} highlight />
        <Kpi label={t('coupons.page.active')} value={f.number(activeCoupons)} />
        <Kpi label={t('coupons.page.expired')} value={f.number(expiredCoupons)} />
        <Kpi label={t('coupons.page.fromCampaigns')} value={f.number(campaignCoupons)} />
      </WidgetArea>

    </div>
  )
}

// Keys the table Suspense on the query string so filter/pagination changes re-trigger the shimmer
// while the stats + filters above stay mounted.
function CouponsListSection({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const t = useTranslations('admin.commerce')
  const key = listKey(resolvedSearchParams)
  const value = t('coupons.columns.value')
  const minPurchase = t('coupons.columns.minPurchase')
  const usage = t('coupons.columns.usage')
  return (
    <Suspense key={key} fallback={<LoadingTable columns={[t('coupons.columns.code'), t('coupons.columns.type'), value, minPurchase, usage, t('coupons.columns.validUntil'), t('coupons.columns.status')]} numeric={[value, minPurchase, usage]} />}>
      <CouponsListContent resolvedSearchParams={resolvedSearchParams} />
    </Suspense>
  )
}

async function CouponsListContent({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const page = Math.max(1, parseInt(resolvedSearchParams.page || '1', 10))
  const sort = resolvedSearchParams.sort
  const dir = resolvedSearchParams.dir as 'asc' | 'desc' | undefined
  const q = normalizeQuery(COUPONS_ENTITY, resolvedSearchParams)

  const { coupons, total } = await queryCoupons(q, { page, limit: PAGE_SIZE, sort, dir })
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/coupons')
    const res = await queryCoupons(normalizeQuery(COUPONS_ENTITY, resolvedSearchParams), { page: p, limit: PAGE_SIZE, sort, dir })
    return { rows: res.coupons as CouponRow[], total: res.total }
  }

  const currentListUrl = (() => {
    const params = new URLSearchParams(`tab=list&${canonicalQuery(q, COUPON_FIELDS)}`)
    if (sort) params.set('sort', sort)
    if (dir) params.set('dir', dir)
    if (page > 1) params.set('page', String(page))
    return `/admin/coupons?${params}`
  })()

  return (
    <CouponsTable
      coupons={coupons as CouponRow[]}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      query={{ ...q, sort, dir }}
      backUrl={currentListUrl}
      loadPage={loadPage}
    />
  )
}

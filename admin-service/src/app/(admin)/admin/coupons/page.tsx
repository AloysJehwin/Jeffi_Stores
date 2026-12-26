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
import { queryMany } from '@/lib/shared/db'
import { getCouponsSummary, queryCoupons } from '@/lib/queries/coupons'
import { COUPONS_ENTITY } from '@/lib/filters/entities/coupons'
import { COUPON_ALIASES, COUPON_FIELDS, COUPON_SEARCH } from '@/lib/filters/fields/coupons'
import CouponsTable, { type CouponRow } from './_components/CouponsTable'
import { DraftLockBadge, Kpi, ListFilters, PageBody, PageHeader, TabActionsHost } from '@/components/admin/kit'
import DraftRowActions from '@/components/admin/DraftRowActions'
import { draftLockChips } from '@/lib/admin/draft-locks'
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
        <PageDrafts type="coupon">
          <Suspense fallback={null}>
            <CouponPendingDrafts />
          </Suspense>
        </PageDrafts>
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
// Publish / discard rows for the Drafts tab.
async function CouponPendingDrafts() {
  const host = await getHost()
  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'coupons:write')
  const [editDrafts, createDrafts] = await Promise.all([
    // Edit-drafts: one row per draft (several admins can each hold one of the same coupon).
    // A new coupon edited before its first publish has one too, and is listed here.
    queryMany<{ id: string; coupon_id: string; code: string; title: string | null; author: string | null; is_new: boolean; updated_at: string }>(
      `SELECT cd.id, cd.coupon_id, COALESCE(NULLIF(cd.fields->>'code', ''), c.code) AS code, cd.title, c.is_draft AS is_new, cd.updated_at,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.email) AS author
       FROM coupon_drafts cd
       JOIN coupons c ON c.id = cd.coupon_id
       LEFT JOIN admins ad ON ad.id = cd.author_admin_id LEFT JOIN users u ON u.id = ad.user_id
       ORDER BY cd.updated_at DESC
       LIMIT 200`
    ),
    // Create-drafts: brand-new coupons never published to the live list (is_draft = true), no draft yet.
    queryMany<{ id: string; code: string; created_at: string }>(
      `SELECT c.id, c.code, c.created_at FROM coupons c
       WHERE c.is_draft = true AND NOT EXISTS (SELECT 1 FROM coupon_drafts cd WHERE cd.coupon_id = c.id)
       ORDER BY c.created_at DESC LIMIT 200`
    ),
  ])
  const pendingDrafts = editDrafts
  const pendingDraftsCount = editDrafts.length + createDrafts.length
  if (!pendingDraftsCount) return null
  const locks = await draftLockChips('coupon', [...createDrafts.map(d => d.id), ...editDrafts.map(d => d.id)])
  const t = await getTranslations('admin.commerce')

  return (
        <details open className="group rounded-xl border border-amber-500/40 bg-amber-500/5">
          <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 px-4 h-11">
            <span className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-400">
              <svg
                className="w-4 h-4 shrink-0 transition-transform rtl:-scale-x-100 group-open:rotate-90 rtl:group-open:-rotate-90"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
              {t('coupons.page.readyToPublish', { count: pendingDraftsCount })}
            </span>
            <span className="text-xs text-foreground-muted">{t('coupons.page.notYetPublished')}</span>
          </summary>
          <div className="border-t border-amber-500/30 overflow-hidden">
            <div className="divide-y divide-amber-500/20">
              {/* Create-drafts: brand-new coupons not yet on the live list. Publish activates them. */}
              {createDrafts.map(d =>
                canWrite ? (
                  <DraftRowActions
                    key={`new-${d.id}`}
                    entityId={d.id}
                    name={d.code}
                    subtitle={t('coupons.page.newUnpublished')}
                    updatedAt={d.created_at}
                    editHref={ap(`/admin/coupons/${d.id}/edit`, host)}
                    publishPath={`/api/admin/coupons/${d.id}`}
                    publishMethod="PATCH"
                    publishBody={{ is_draft: false, is_active: true }}
                    publishConfirm={t('coupons.page.publishConfirm', { code: d.code })}
                    discardPath={`/api/admin/coupons/${d.id}`}
                    discardConfirm={t('coupons.page.discardConfirm', { code: d.code })}
                    writeScope="coupons:write"
                    entityLabel={t('coupons.noun')}
                    lock={locks[d.id]}
                  />
                ) : (
                  <div key={`new-${d.id}`} className="px-4 py-2.5 flex items-center gap-2">
                    <p className="min-w-0 text-sm font-medium text-amber-700 dark:text-amber-400 font-mono truncate" title={d.code}>
                      {d.code}
                    </p>
                    <span className="text-xs text-amber-600 dark:text-amber-400">{t('coupons.page.newBadge')}</span>
                    <DraftLockBadge lock={locks[d.id]} mine={locks[d.id]?.mine} />
                  </div>
                )
              )}
              {pendingDrafts.map(d =>
                canWrite ? (
                  <DraftRowActions
                    key={d.id}
                    entityId={d.coupon_id}
                    name={d.title ? `${d.code} · ${d.title}` : d.code}
                    subtitle={[d.is_new ? t('coupons.page.newUnpublished') : null, d.author ? t('coupons.page.draftBy', { author: d.author }) : null].filter(Boolean).join(' · ') || null}
                    updatedAt={d.updated_at}
                    editHref={ap(`/admin/coupons/${d.coupon_id}/edit?draft=${d.id}`, host)}
                    publishPath={`/api/admin/coupons/${d.coupon_id}/publish?draft=${d.id}`}
                    publishConfirm={d.is_new ? t('coupons.page.publishConfirm', { code: d.code }) : undefined}
                    discardPath={`/api/admin/coupons/${d.coupon_id}/draft?draft=${d.id}`}
                    writeScope="coupons:write"
                    entityLabel={t('coupons.noun')}
                    lock={locks[d.id]}
                  />
                ) : (
                  <div key={d.id} className="px-4 py-2.5 flex items-center gap-2">
                    <p className="min-w-0 text-sm font-medium text-amber-700 dark:text-amber-400 font-mono truncate" title={d.title ? `${d.code} · ${d.title}` : d.code}>
                      {d.title ? `${d.code} · ${d.title}` : d.code}
                    </p>
                    <DraftLockBadge lock={locks[d.id]} mine={locks[d.id]?.mine} />
                  </div>
                )
              )}
            </div>
          </div>
        </details>
  )
}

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

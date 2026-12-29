export const dynamic = 'force-dynamic'

import { listKey } from '@/lib/admin/list-key'
import { Suspense } from 'react'
import { normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { Kpi, ListFilters, PageBody, PageHeader, SplitRow, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { LoadingChart, LoadingTable, Sk } from '@/components/admin/kit/skeleton'
import { cookies } from 'next/headers'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { redirect } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { formatNumber } from '@jeffi/i18n'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { getRfqMonthly, getRfqStatusCounts, listBusinessRfqs } from '@/lib/admin/business-rfqs'
import { RFQ_ENTITY } from '@/lib/filters/entities/business-rfqs'
import { RFQ_FIELDS, RFQ_SEARCH } from '@/lib/filters/fields/business-rfqs'
import BusinessRfqsTable from './_components/BusinessRfqsTable'
import RfqTrendChart, { type RfqTrendPoint } from './_components/RfqTrendChart'
import RfqsOverview from './_components/RfqsOverview'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { requireListAccess } from '@/lib/admin/list-access'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

// Status tiles and the 12-month trend over every RFQ the filters match.
async function BusinessRFQsStats({ q }: { q: FilterQuery }) {
  const t = await getTranslations('admin.customers')
  const [byStatus, trendRows] = await Promise.all([getRfqStatusCounts(q), getRfqMonthly(q)])

  const total = Object.values(byStatus).reduce((sum, n) => sum + n, 0)
  const tiles = [
    { id: 'total', label: t('business.rfqs.total'), value: total },
    { id: 'pending', label: t('business.status.pending'), value: byStatus.pending || 0 },
    { id: 'in_review', label: t('business.rfqs.inReview'), value: (byStatus.reviewed || 0) + (byStatus.negotiating || 0) },
    { id: 'offer_accepted', label: t('business.status.offer_accepted'), value: byStatus.offer_accepted || 0 },
    { id: 'converted', label: t('business.status.converted'), value: byStatus.converted || 0 },
    { id: 'rejected', label: t('business.status.rejected'), value: byStatus.rejected || 0 },
  ]

  return (
    <SplitRow
      at="xl"
      className="animate-fade-in"
      wide={
        <WidgetArea area="business.rfqs.list.kpis" tour="businessRfqs.stats" className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:auto-rows-fr">
          {tiles.map((tile, i) => (
            <Kpi key={tile.id} label={tile.label} value={formatNumber(tile.value)} highlight={i === 0} />
          ))}
        </WidgetArea>
      }
      narrow={
        <WidgetArea area="business.rfqs.list.trend" kind="blocks" cols={1} className="xl:flex xl:flex-col xl:[&>*]:flex-1">
          <RfqTrendChart data={buildMonthlyTrend(trendRows)} />
        </WidgetArea>
      }
    />
  )
}

// Pads the grouped-by-month rows to a continuous 12-month window ending this
// month, so sparse months render as zero bars rather than gaps.
function buildMonthlyTrend(rows: { month: string; count: string }[]): RfqTrendPoint[] {
  const counts = new Map(rows.map(r => [r.month, parseInt(r.count, 10) || 0]))
  const out: RfqTrendPoint[] = []
  const now = new Date()
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    out.push({ month: key, count: counts.get(key) || 0 })
  }
  return out
}

export default function BusinessRFQsPage({ searchParams }: { searchParams: Promise<SP> }) {
  // Auth gating + redirect must run BEFORE any list content renders, so an
  // unauthorized user never sees the shell.
  return <BusinessRFQsShell searchParams={searchParams} />
}

async function BusinessRFQsShell({ searchParams }: { searchParams: Promise<SP> }) {
  const t = await getTranslations('admin.customers')
  const resolvedSearchParams = await searchParams
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())
  const host = await getHost()
  if (!token) redirect(ap('/admin/login', host))
  const session = await verifyToken(token.value).catch(() => null)
  if (!session || !hasScope(session.role, session.scopes || [], 'business_rfqs:read'))
    redirect(ap('/admin/home', host))

  // Overview by default; any list filter (or ?page) opens the list.
  const showDrafts = resolvedSearchParams.tab === 'drafts'
  const showList = !showDrafts && isListUrl(resolvedSearchParams, RFQ_FIELDS)
  const href = (tab: string) => ap(tabHref('/admin/business/rfqs', tab, resolvedSearchParams, RFQ_FIELDS), host)
  const q = normalizeQuery(RFQ_ENTITY, resolvedSearchParams)

  return (
    <PageBody>
      <PageHeader title={t('business.rfqs.title')} description={t('business.rfqs.description')} />

      <TabActionsHost keepLine={showList}>
      <div data-tour="businessRfqs.tabs">
      <TabLinks
        tabs={[
          { id: 'overview', label: t('business.overviewTab'), href: href('overview') },
          { id: 'list', label: t('business.rfqs.allRfqs'), href: href('list') },
          { id: 'drafts', label: <DraftsTabLabel type="rfq_reply" label={t('business.rfqs.draftReplies')} />, href: ap('/admin/business/rfqs?tab=drafts', host) },
        ]}
        value={showDrafts ? 'drafts' : showList ? 'list' : 'overview'}
      />
      </div>

      {showDrafts ? (
        <PageDrafts type="rfq_reply" />
      ) : !showList ? (
        <div data-tour="businessRfqs.overview">
        <Suspense fallback={null}>
          <RfqsOverview />
        </Suspense>
        </div>
      ) : (
        <>
          <Suspense key={JSON.stringify(q)} fallback={<StatsSkeleton />}>
            <BusinessRFQsStats q={q} />
          </Suspense>

          <div data-tour="businessRfqs.filters">
          <ListFilters entity="business_rfqs" fields={RFQ_FIELDS} search={RFQ_SEARCH} noun={t('business.rfqs.noun')} tab="list" exportable />
          </div>

          {/* Table re-shimmers on filter/pagination change while the shell stays mounted */}
          <div data-tour="businessRfqs.table">
          <Suspense key={listKey(resolvedSearchParams)} fallback={<LoadingTable columns={[t('business.col.rfqNumber'), t('business.col.company'), t('business.col.contact'), t('business.col.items'), t('business.col.status'), t('business.col.submitted'), '']} numeric={[t('business.col.items')]} />}>
            <BusinessRFQsListContent q={q} page={resolvedSearchParams.page} sp={resolvedSearchParams} host={host} />
          </Suspense>
          </div>
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}

function StatsSkeleton() {
  const t = useTranslations('admin.customers')
  const labels = [t('business.rfqs.total'), t('business.status.pending'), t('business.rfqs.inReview'), t('business.status.offer_accepted'), t('business.status.converted'), t('business.status.rejected')]
  return (
    <SplitRow
      at="xl"
      wide={
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:auto-rows-fr">
          {labels.map(l => (
            <div key={l} className="flex flex-col gap-1 rounded-xl border border-border-default bg-surface-elevated p-3 sm:p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{l}</p>
              <Sk className="mt-1 h-6 w-16" />
            </div>
          ))}
        </div>
      }
      narrow={<LoadingChart title={t('business.rfqs.trend.title')} height="h-40" />}
    />
  )
}

async function rfqPage(q: FilterQuery, page: number, sp: SP, host: string) {
  const { rows, total } = await listBusinessRfqs(q, page, PAGE_SIZE, { get: k => sp[k] ?? null })
  return {
    total,
    rows: rows.map(rfq => ({
      id: rfq.id,
      rfq_number: rfq.rfq_number,
      status: rfq.status,
      item_count: rfq.item_count,
      created_at: rfq.created_at,
      company_name: rfq.company_name,
      first_name: rfq.first_name,
      last_name: rfq.last_name,
      email: rfq.email,
      href: ap(`/admin/business/rfqs/${rfq.id}/view`, host),
    })),
  }
}

async function BusinessRFQsListContent({ q, page: pageParam, sp, host }: { q: FilterQuery; page?: string; sp: SP; host: string }) {
  const page = Math.max(1, parseInt(pageParam || '1', 10) || 1)
  const { rows: rfqs, total } = await rfqPage(q, page, sp, host)
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/business/rfqs')
    return rfqPage(q, p, sp, host)
  }

  return <BusinessRfqsTable total={total} page={page} pageSize={PAGE_SIZE} rfqs={rfqs} loadPage={loadPage} />
}

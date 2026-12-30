import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { buildWhere, normalizeQuery, sortClause, withColumnSorts, type FilterQuery, type SortDef } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { Plus } from 'lucide-react'
import { TabAction } from '@/components/admin/channels/ui'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { queryMany, queryCount, queryOne } from '@/lib/shared/db'
import { BRANDS_ENTITY, BRAND_PRODUCTS_SQL } from '@/lib/filters/entities/brands'
import { BRAND_ALIASES, BRAND_FIELDS, BRAND_SEARCH } from '@/lib/filters/fields/brands'
import { Kpi, ListFilters, PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
import BrochureButton from '@/components/admin/BrochureButton'
import BrandsTable from './_components/BrandsTable'
import GroupOverview from '../categories/_components/GroupOverview'
import { TabMemory } from '../products/_components/catalog-overview'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import { requireListAccess } from '@/lib/admin/list-access'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

const BRAND_SORT: SortDef = withColumnSorts({
  sorts: { name: 'b.name', slug: 'b.slug', website: 'b.website', status: '(NOT b.is_active)' },
  defaultSql: 'b.name ASC',
  tiebreak: 'b.id',
}, BRANDS_ENTITY)

async function getFilteredBrands(q: FilterQuery, opts: { page?: number; limit?: number; sp?: SP } = {}) {
  const w = buildWhere(BRANDS_ENTITY, q)
  const limit = opts.limit || 25
  const offset = ((opts.page || 1) - 1) * limit
  const order = sortClause({ get: k => opts.sp?.[k] ?? null }, BRAND_SORT)
  const [brands, total] = await Promise.all([
    queryMany(`SELECT b.*, ${BRAND_PRODUCTS_SQL}::int AS on_sale FROM brands b ${w.where} ${order} LIMIT $${w.nextIdx} OFFSET $${w.nextIdx + 1}`, [
      ...w.params,
      limit,
      offset,
    ]),
    queryCount(`SELECT COUNT(*) FROM brands b ${w.where}`, w.params),
  ])
  return { brands, total }
}

async function AddBrandButton() {
  const host = await getHost()
  const t = await getTranslations('admin.commerce')
  return <TabAction href={ap('/admin/brands/add', host)} icon={<Plus className="w-4 h-4" />} label={t('brands.addNew')} tour="brands.add" />
}

/** KPIs over every brand the filters match. */
async function BrandsStats({ q }: { q: FilterQuery }) {
  const w = buildWhere(BRANDS_ENTITY, q)
  const stats = await queryOne<{ total: number; active: number }>(
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE b.is_active)::int AS active FROM brands b ${w.where}`,
    w.params
  )

  const totalBrands = stats?.total ?? 0
  const activeBrands = stats?.active ?? 0
  const inactiveBrands = totalBrands - activeBrands
  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  const f = await getStoreFormatters()

  return (
    <div className="animate-fade-in space-y-4">
      <WidgetArea area="brands.list.kpis">
        <Kpi label={t('brands.stats.total')} value={f.number(totalBrands)} highlight />
        <Kpi label={tc('status.active')} value={f.number(activeBrands)} />
        <Kpi label={tc('status.inactive')} value={f.number(inactiveBrands)} />
      </WidgetArea>
    </div>
  )
}

async function BrandsListContent({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const page = Math.max(1, parseInt(resolvedSearchParams.page || '1', 10))
  const q = normalizeQuery(BRANDS_ENTITY, resolvedSearchParams)
  const { brands, total } = await getFilteredBrands(q, { page, limit: PAGE_SIZE, sp: resolvedSearchParams })
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/brands')
    const res = await getFilteredBrands(normalizeQuery(BRANDS_ENTITY, resolvedSearchParams), { page: p, limit: PAGE_SIZE, sp: resolvedSearchParams })
    return { rows: res.brands as any[], total: res.total }
  }
  const currentListUrl = tabHref('/admin/brands', 'list', resolvedSearchParams, BRAND_FIELDS, { aliases: BRAND_ALIASES })

  return (
    <BrandsTable
      brands={brands as any[]}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      isActive={q.active}
      search={q.search}
      backUrl={page > 1 ? `${currentListUrl}&page=${page}` : currentListUrl}
      loadPage={loadPage}
    />
  )
}

export default async function BrandsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const host = await getHost()
  const tab = sp.tab === 'drafts' ? 'drafts' : isListUrl(sp, BRAND_FIELDS, { aliases: BRAND_ALIASES }) ? 'list' : 'overview'
  const href = (id: string) => ap(tabHref('/admin/brands', id, sp, BRAND_FIELDS, { aliases: BRAND_ALIASES }), host)
  const q = normalizeQuery(BRANDS_ENTITY, sp)
  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  return (
    <PageBody>
      <PageHeader title={t('brands.title')} description={t('brands.description')} />

      <TabActionsHost keepLine={tab === 'list'}>
      <div data-tour="brands.tabs">
      <TabLinks
        tabs={[
          { id: 'overview', label: t('brands.tabs.overview'), href: href('overview') },
          { id: 'list', label: t('brands.title'), href: href('list') },
          { id: 'drafts', label: <DraftsTabLabel type="brand" />, href: href('drafts') },
        ]}
        value={tab}
        scroll={false}
        actions={
          <>
            <RequireWrite scope="products:write">
              <BrochureButton mode="brand" />
            </RequireWrite>
            <RequireWrite scope="brands:write">
              <Suspense fallback={null}>
                <AddBrandButton />
              </Suspense>
            </RequireWrite>
          </>
        }
      />
      </div>
      <Suspense fallback={null}>
        <TabMemory storageKey="brand" tab={tab} explicit={typeof sp.tab === 'string'} />
      </Suspense>

      {tab === 'overview' ? (
        <Suspense fallback={null}>
          <GroupOverview dim="brand" />
        </Suspense>
      ) : tab === 'drafts' ? (
        <PageDrafts type="brand" />
      ) : (
        <>
          <Suspense key={JSON.stringify(q)} fallback={<LoadingKpis labels={[t('brands.stats.total'), tc('status.active'), tc('status.inactive')]} />}>
            <BrandsStats q={q} />
          </Suspense>

          <div data-tour="brands.filters">
          <ListFilters
            entity="brands"
            fields={BRAND_FIELDS}
            aliases={BRAND_ALIASES}
            search={BRAND_SEARCH}
            noun={t('brands.title')}
            tab="list"
            exportable
          />
          </div>

          <BrandsListSection resolvedSearchParams={sp} />
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}


// Keys the table Suspense on the query string so filter/pagination changes re-trigger the shimmer
// while the stats + filters above stay mounted.
function BrandsListSection({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const key = listKey(resolvedSearchParams)
  const t = useTranslations('admin.commerce')
  return (
    <Suspense key={key} fallback={<LoadingTable columns={[t('brands.labels.brand'), t('brands.labels.slug'), t('brands.labels.website'), t('brands.labels.status'), '']} />}>
      <div data-tour="brands.table">
        <BrandsListContent resolvedSearchParams={resolvedSearchParams} />
      </div>
    </Suspense>
  )
}

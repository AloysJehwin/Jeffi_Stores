import { Suspense } from 'react'
import { getTranslations } from 'next-intl/server'
import { getAppRegion, getStoreFormatters } from '@/lib/i18n/store-formatters'
import { canonicalQuery, normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { pageUrls } from '@/lib/admin/page-urls'
import { ChevronRight, Languages, Plus } from 'lucide-react'
import { TabAction } from '@/components/admin/channels/ui'
import { cookies, headers } from 'next/headers'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { verifyToken } from '@/lib/auth/jwt'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import {
  getFilteredProducts,
  getAllCategories,
  getAllBrands,
  getProductBreakdowns,
  getProductsSummary,
  getFeaturedProductCount,
} from '@/lib/queries'
import { queryOne, queryMany } from '@/lib/shared/db'
import { localizeForStaff } from '@/lib/i18n/content/staff'
import { STAFF_PRODUCT_LIST } from '@/lib/i18n/content/staff-lists'
import CopySku from '@/components/ui/CopySku'
import ProductsTableClient from './ProductsTableClient'
import { BarcodesButton } from './_components/BarcodesToggle'
import DraftRowActions from '@/components/admin/DraftRowActions'
import { DraftLockBadge, Kpi, ListFilters, PageBody, PageHeader, SplitRow, TabActionsHost } from '@/components/admin/kit'
import { draftLockChips } from '@/lib/admin/draft-locks'
import ProductBreakdownChart from '@/components/admin/ProductBreakdownChart'
import { adminCookieName } from '@/lib/auth/admin-cookie'
import { getSpecFilterFields } from '@/lib/catalog/product-attribute-filters'
import { PRODUCTS_ENTITY } from '@/lib/filters/entities/products'
import { PRODUCT_SEARCH, productFields } from '@/lib/filters/fields/products'
import { PRODUCT_CHANNELS, productChannel } from '@/lib/channels/product-channels'
import { resolveListTab } from '@/lib/overviews/catalog'
import ProductsOverview from './_components/ProductsOverview'
import { TabLinks, TabMemory } from './_components/catalog-overview'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import { requireListAccess } from '@/lib/admin/list-access'
import { getContentLocales } from '@/lib/i18n/content/source'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'

export const dynamic = 'force-dynamic'
export const revalidate = 0

const PAGE_SIZE = 25

type SP = { [key: string]: string | undefined }

async function ProductsListContent({
  resolvedSearchParams,
  isSuperAdmin,
  canWrite,
}: {
  resolvedSearchParams: SP
  isSuperAdmin: boolean
  canWrite: boolean
}) {
  const host = await getHost()
  const page = Math.max(1, parseInt(resolvedSearchParams.page || '1', 10))
  const sort = resolvedSearchParams.sort
  const dir = resolvedSearchParams.dir as 'asc' | 'desc' | undefined

  const [{ products, total }, featuredCount] = await Promise.all([
    getFilteredProducts({
      category_id: resolvedSearchParams.category_id,
      brand_id: resolvedSearchParams.brand_id,
      is_active: resolvedSearchParams.is_active,
      stock: resolvedSearchParams.stock,
      search: resolvedSearchParams.search,
      attributes: resolvedSearchParams,
      page,
      limit: PAGE_SIZE,
      sort,
      dir,
    }),
    // Store-wide, not the page shown: it enforces the 6-featured limit in FeaturedToggleButton.
    getFeaturedProductCount(),
  ])

  const listParams = (p: number) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(resolvedSearchParams)) {
      if (k !== 'page' && k !== '_adv' && typeof v === 'string' && v) params.set(k, v)
    }
    if (p > 1) params.set('page', String(p))
    return params.toString()
  }
  const currentListUrl = `/admin/products${listParams(page) ? `?${listParams(page)}` : ''}`
  const buildUrl = (p: number) => ap(`/admin/products${listParams(p) ? `?${listParams(p)}` : ''}`, host)

  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/products')
    const res = await getFilteredProducts({
      category_id: resolvedSearchParams.category_id,
      brand_id: resolvedSearchParams.brand_id,
      is_active: resolvedSearchParams.is_active,
      stock: resolvedSearchParams.stock,
      search: resolvedSearchParams.search,
      attributes: resolvedSearchParams,
      page: p,
      limit: PAGE_SIZE,
      sort,
      dir,
    })
    return { rows: await localizeForStaff(res.products || [], STAFF_PRODUCT_LIST), total: res.total }
  }

  return (
    <ProductsTableClient
      loadPage={loadPage}
      products={await localizeForStaff(products || [], STAFF_PRODUCT_LIST)}
      featuredCount={featuredCount}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      pageUrls={pageUrls(buildUrl)}
      backUrl={currentListUrl}
      isSuperAdmin={isSuperAdmin}
      canWrite={canWrite}
    />
  )
}

// Stat cards: counts follow the filters; stock value, featured and categories are store-wide.
async function ProductsStats({ q }: { q: FilterQuery }) {
  const [stats, summary] = await Promise.all([getProductBreakdowns(), getProductsSummary(q)])
  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  const [f, region] = await Promise.all([getStoreFormatters(), getAppRegion()])

  const featuredCount = stats.featured
  const activeCount = summary.active
  const totalCount = summary.total
  const categoryCount = stats.categories

  return (
    <SplitRow
      at="xl"
      scroll="narrow"
      className="animate-fade-in"
      wide={
        <WidgetArea area="products.list.kpis">
          <Kpi
            label={t('products.stats.inventoryValue')}
            value={region.isIndia ? `Rs. ${f.number(stats.inventoryValue, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : f.money(stats.inventoryValue)}
            highlight
          />
          <Kpi label={t('products.stats.total')} value={f.number(totalCount)} />
          <Kpi label={tc('status.active')} value={f.number(activeCount)} />
          <Kpi label={t('products.stats.featured')} value={`${featuredCount}/6`} sub={t('products.stats.featuredSub')} />
          <Kpi label={t('products.stats.categories')} value={f.number(categoryCount)} />
          <Kpi label={tc('status.inactive')} value={f.number(totalCount - activeCount)} />
        </WidgetArea>
      }
      narrow={
        <WidgetArea area="products.list.breakdown" kind="blocks" cols={1}>
          <ProductBreakdownChart
            byCategory={stats.byCategory}
            byBrand={stats.byBrand}
            byStock={stats.byStock}
            byInventoryValue={stats.byInventoryValue}
          />
        </WidgetArea>
      }
    />
  )
}

// Publish / discard rows for the Drafts tab: create-drafts (never published) and staged edits.
async function ProductPendingDrafts() {
  const host = await getHost()
  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'products:write')
  const [pendingDrafts, createDrafts] = await Promise.all([
    // Edit-drafts: unpublished CHANGES staged against a live product (product_drafts).
    // One row per draft: several admins can each have one open on a product.
    queryMany<{ id: string; product_id: string; name: string; sku: string; title: string | null; author: string | null; updated_at: string }>(
      `SELECT pd.id, pd.product_id, p.name, p.sku, pd.title, pd.updated_at,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.email) AS author
       FROM product_drafts pd
       JOIN products p ON p.id = pd.product_id
       LEFT JOIN admins ad ON ad.id = pd.author_admin_id LEFT JOIN users u ON u.id = ad.user_id
       WHERE p.is_draft = false
       ORDER BY pd.updated_at DESC
       LIMIT 200`
    ),
    // Create-drafts: brand-new products never published to the live list (is_draft = true).
    queryMany<{ id: string; name: string; sku: string; created_at: string }>(
      `SELECT id, name, sku, created_at FROM products WHERE is_draft = true ORDER BY created_at DESC LIMIT 200`
    ),
  ])

  const pendingDraftsCount = pendingDrafts.length + createDrafts.length
  const locks = await draftLockChips('product', [...createDrafts.map(d => d.id), ...pendingDrafts.map(d => d.id)])
  if (!pendingDraftsCount) return null
  const t = await getTranslations('admin.commerce')
  return (
            <details open className="group rounded-xl border border-amber-500/40 bg-amber-500/5">
              <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 px-4 py-1 min-h-11">
                <span className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-400">
                  <ChevronRight aria-hidden className="w-4 h-4 shrink-0 transition-transform group-open:rotate-90" />
                  {t('products.drafts.readyToPublish', { count: pendingDraftsCount })}
                </span>
                <span className="text-xs text-foreground-muted">{t('products.drafts.notPublished')}</span>
              </summary>
              <div className="border-t border-amber-500/30 overflow-hidden">
                <div className="max-h-72 overflow-y-auto divide-y divide-amber-500/20">
                  {/* Create-drafts: brand-new products not yet on the live list. Publish activates them. */}
                  {createDrafts.map(d =>
                    canWrite ? (
                      <DraftRowActions
                        key={`new-${d.id}`}
                        entityId={d.id}
                        name={d.name}
                        subtitle={t('products.drafts.newSubtitle', { sku: d.sku })}
                        updatedAt={d.created_at}
                        editHref={ap(`/admin/products/${d.id}/edit`, host)}
                        publishPath={`/api/admin/products/${d.id}/publish`}
                        publishConfirm={t('products.drafts.publishConfirm', { name: d.name })}
                        discardPath={`/api/admin/products/${d.id}/draft`}
                        discardConfirm={t('products.drafts.discardConfirm', { name: d.name })}
                        writeScope="products:write"
                        entityLabel={t('products.drafts.entity')}
                        lock={locks[d.id]}
                      />
                    ) : (
                      <div key={`new-${d.id}`} className="px-4 py-2.5 flex items-center gap-2">
                        <p className="min-w-0 text-sm font-medium text-foreground truncate" title={d.name}>{d.name}</p>
                        <p className="text-xs text-foreground-muted font-mono inline-flex min-w-0 max-w-[45%] items-center gap-1">
                          <span className="truncate" title={d.sku || undefined}><Ltr>{d.sku}</Ltr></span>
                          {d.sku && <CopySku sku={d.sku} />}
                        </p>
                        <span className="shrink-0 text-xs text-foreground-muted">{t('products.drafts.new')}</span>
                        <DraftLockBadge lock={locks[d.id]} mine={locks[d.id]?.mine} />
                      </div>
                    )
                  )}
                  {pendingDrafts.map(d => {
                    const name = d.title ? `${d.name} · ${d.title}` : d.name
                    const sub = [d.sku, d.author ? t('products.drafts.draftBy', { author: d.author }) : null].filter(Boolean).join(' — ')
                    return canWrite ? (
                      <DraftRowActions
                        key={d.id}
                        entityId={d.product_id}
                        name={name}
                        subtitle={sub}
                        updatedAt={d.updated_at}
                        editHref={ap(`/admin/products/${d.product_id}/edit?draft=${d.id}`, host)}
                        publishPath={`/api/admin/products/${d.product_id}/publish?draft=${d.id}`}
                        discardPath={`/api/admin/products/${d.product_id}/draft?draft=${d.id}`}
                        writeScope="products:write"
                        entityLabel={t('products.drafts.entity')}
                        lock={locks[d.id]}
                      />
                    ) : (
                      <div key={d.id} className="px-4 py-2.5 flex items-center gap-2">
                        <p className="min-w-0 text-sm font-medium text-foreground truncate" title={name}>{name}</p>
                        <p className="text-xs text-foreground-muted font-mono inline-flex min-w-0 max-w-[45%] items-center gap-1">
                          <span className="truncate" title={d.sku || undefined}><Ltr>{d.sku}</Ltr></span>
                          {d.sku && <CopySku sku={d.sku} />}
                        </p>
                        <DraftLockBadge lock={locks[d.id]} mine={locks[d.id]?.mine} />
                      </div>
                    )
                  })}
                </div>
              </div>
            </details>
          )
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const host = await getHost()
  const sp = await searchParams
  const tab = sp.tab === 'drafts' ? 'drafts' : resolveListTab(sp)

  // Read admin role for super_admin-only features (e.g. delete product)
  const cookieStore = await cookies()
  const token = cookieStore.get(await adminCookieName())
  let isSuperAdmin = false
  if (token) {
    try {
      const payload = (await verifyToken(token.value)) as any
      isSuperAdmin = isPlatformOwner(payload?.role || '')
    } catch {}
  }

  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'products:write')

  const [categories, brands, specFields, region] = await Promise.all([
    getAllCategories(),
    getAllBrands(),
    getSpecFilterFields(),
    getAppRegion(),
  ])

  const allCats: any[] = categories || []
  const mainCats = allCats.filter((c: any) => !c.parent_category_id)
  const categoryOptions = mainCats.flatMap((cat: any) => {
    const subs = allCats.filter((c: any) => c.parent_category_id === cat.id)
    return [{ value: cat.id, label: cat.name }, ...subs.map((sub: any) => ({ value: sub.id, label: `— ${sub.name}` }))]
  })
  const fields = productFields(
    categoryOptions,
    (brands || []).map((b: any) => ({ value: b.id, label: b.name })),
    specFields,
    region.isIndia,
    PRODUCT_CHANNELS.filter(c => hasScope(role, scopes, productChannel(c).readScope))
  )
  const q = normalizeQuery(PRODUCTS_ENTITY, sp)
  const t = await getTranslations('admin.commerce')
  const tc = await getTranslations('common')
  const tg = await getTranslations('admin.content.glossary')
  // The glossary only matters once the store offers a second language.
  const multilingual = (await getContentLocales().catch(() => null))?.targets.length

  return (
    <PageBody>
      <PageHeader title={t('products.page.title')} description={t('products.page.description')} />

      <TabActionsHost>
      <div data-tour="products.tabs">
      <TabLinks
        base="/admin/products"
        active={tab}
        query={canonicalQuery(sp, fields)}
        tabs={[
          { id: 'overview', label: t('products.page.tabOverview') },
          { id: 'list', label: t('products.page.title') },
          { id: 'drafts', label: <DraftsTabLabel type="product" /> },
        ]}
        actions={
          <>
            {!!multilingual && <TabAction href={ap('/admin/products/glossary', host)} icon={<Languages className="w-4 h-4" />} label={tg('title')} />}
            {canWrite && (
              <TabAction
                href={ap('/admin/products/add', host)}
                icon={<Plus className="w-4 h-4" />}
                label={t('products.page.addNew')}
                tour="products.add"
              />
            )}
          </>
        }
      />
      </div>
      <Suspense fallback={null}>
        <TabMemory storageKey="products" tab={tab} explicit={typeof sp.tab === 'string'} />
      </Suspense>

      {tab === 'overview' ? (
        <Suspense fallback={null}>
          <ProductsOverview fields={fields} />
        </Suspense>
      ) : tab === 'drafts' ? (
        <PageDrafts type="product">
          <Suspense fallback={null}>
            <ProductPendingDrafts />
          </Suspense>
        </PageDrafts>
      ) : (
        <>
          <Suspense key={JSON.stringify(q)} fallback={<LoadingKpis labels={[t('products.stats.inventoryValue'), t('products.stats.total'), tc('status.active'), t('products.stats.featured'), t('products.stats.categories'), tc('status.inactive')]} />}>
            <ProductsStats q={q} />
          </Suspense>

          <div data-tour="products.filters">
            <ListFilters
              entity="products"
              fields={fields}
              search={PRODUCT_SEARCH}
              noun={t('products.page.title')}
              tab="list"
              exportable
            >
              <BarcodesButton />
            </ListFilters>
          </div>

          <ProductsListSection searchParams={searchParams} isSuperAdmin={isSuperAdmin} canWrite={canWrite} />
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}


// Resolves searchParams (no DB — near-instant) then keys the table Suspense
// on the query string so filter/pagination changes re-trigger the shimmer
// while the stats + filters above stay mounted.
async function ProductsListSection({
  searchParams,
  isSuperAdmin,
  canWrite,
}: {
  searchParams: Promise<SP>
  isSuperAdmin: boolean
  canWrite: boolean
}) {
  const resolvedSearchParams = await searchParams
  const key = listKey(resolvedSearchParams)
  const t = await getTranslations('admin.commerce')
  const columns = [
    t('products.columns.product'),
    t('products.columns.sku'),
    t('products.columns.category'),
    t('products.columns.brand'),
    t('products.columns.price'),
    t('products.columns.stock'),
    t('products.columns.status'),
  ]
  return (
    <Suspense key={key} fallback={<LoadingTable columns={columns} numeric={[t('products.columns.price')]} />}>
      <div data-tour="products.table">
        <ProductsListContent
          resolvedSearchParams={resolvedSearchParams}
          isSuperAdmin={isSuperAdmin}
          canWrite={canWrite}
        />
      </div>
    </Suspense>
  )
}

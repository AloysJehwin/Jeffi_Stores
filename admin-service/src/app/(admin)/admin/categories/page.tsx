import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { hasFilters, normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { ChevronRight, Plus } from 'lucide-react'
import { TabAction } from '@/components/admin/channels/ui'
import { headers } from 'next/headers'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { hasScope } from '@/lib/auth/scopes'
import { getFilteredCategories } from '@/lib/queries'
import { getCategoriesSummary, queryCategoryTree } from '@/lib/queries/category-list'
import { CATEGORIES_ENTITY } from '@/lib/filters/entities/categories'
import { CATEGORY_ALIASES, CATEGORY_FIELDS, CATEGORY_SEARCH } from '@/lib/filters/fields/categories'
import { queryMany } from '@/lib/shared/db'
import { localizeForStaff } from '@/lib/i18n/content/staff'
import { STAFF_CATEGORY_ROW } from '@/lib/i18n/content/staff-lists'
import CategoriesClient from './CategoriesClient'
import BrochureButton from '@/components/admin/BrochureButton'
import MisassignedProductsBanner from '@/components/admin/MisassignedProductsBanner'
import DraftRowActions from '@/components/admin/DraftRowActions'
import { DraftLockBadge, Kpi, ListBusy, ListFilters, PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
import { draftLockChips } from '@/lib/admin/draft-locks'
import GroupOverview from './_components/GroupOverview'
import { TabMemory } from '../products/_components/catalog-overview'
import PageDrafts, { DraftsTabLabel } from '@/components/admin/drafts/PageDrafts'
import { LoadingKpis, LoadingTable } from '@/components/admin/kit/skeleton'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

type SP = { [key: string]: string | undefined }

/** KPIs over every category the filters match. */
async function CategoriesStats({ q }: { q: FilterQuery }) {
  const [summary, categories, misassignedRows] = await Promise.all([
    getCategoriesSummary(q),
    // Every live category: the misassigned banner moves products into any of them.
    getFilteredCategories({}),
    queryMany<{ id: string; name: string; category_id: string; category_name: string }>(
      `SELECT p.id, p.name, p.category_id, c.name AS category_name
       FROM products p
       JOIN categories c ON p.category_id = c.id
       WHERE p.is_active = true
         AND EXISTS (SELECT 1 FROM categories sub WHERE sub.parent_category_id = p.category_id)
       ORDER BY c.name, p.name`
    ),
  ])

  const t = await getTranslations('admin.commerce')
  const f = await getStoreFormatters()
  const allCategories = categories || []
  const mainCategoriesCount = summary.main
  const totalCategories = summary.total
  const subCategoriesCount = totalCategories - mainCategoriesCount

  return (
    <div className="animate-fade-in space-y-4">
      <WidgetArea area="categories.list.kpis">
        <Kpi label={t('categories.stats.total')} value={f.number(totalCategories)} highlight />
        <Kpi label={t('categories.stats.main')} value={f.number(mainCategoriesCount)} />
        <Kpi label={t('categories.labels.subcategories')} value={f.number(subCategoriesCount)} />
      </WidgetArea>


      {misassignedRows.length > 0 && (
        <MisassignedProductsBanner products={misassignedRows} categories={allCategories} />
      )}
    </div>
  )
}

// Publish / discard rows for the Drafts tab.
async function CategoryPendingDrafts() {
  const host = await getHost()
  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'categories:write')
  const [pendingDrafts, createDrafts] = await Promise.all([
    queryMany<{ id: string; category_id: string; name: string; title: string | null; author: string | null; updated_at: string }>(
      `SELECT cd.id, cd.category_id, c.name, cd.title, cd.updated_at,
              COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.email) AS author
       FROM category_drafts cd
       JOIN categories c ON c.id = cd.category_id
       LEFT JOIN admins ad ON ad.id = cd.author_admin_id LEFT JOIN users u ON u.id = ad.user_id
       ORDER BY cd.updated_at DESC
       LIMIT 200`
    ),
    queryMany<{ id: string; name: string; created_at: string }>(
      `SELECT id, name, created_at FROM categories WHERE is_draft = true ORDER BY created_at DESC LIMIT 200`
    ),
  ])
  const pendingDraftsCount = pendingDrafts.length + createDrafts.length
  if (!pendingDraftsCount) return null
  const locks = await draftLockChips('category', [...createDrafts.map(d => d.id), ...pendingDrafts.map(d => d.id)])
  const t = await getTranslations('admin.commerce')

  return (
        <details open className="group rounded-xl border border-amber-500/40 bg-amber-500/5">
          <summary className="cursor-pointer list-none flex flex-wrap items-center justify-between gap-2 px-4 h-11">
            <span className="flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-400">
              <ChevronRight aria-hidden className="w-4 h-4 shrink-0 transition-transform group-open:rotate-90" />
              {t('categories.drafts.ready', { count: pendingDraftsCount })}
            </span>
            <span className="text-xs text-foreground-muted">{t('categories.drafts.notPublished')}</span>
          </summary>
          <div className="border-t border-amber-500/30 overflow-hidden">
            <div className="divide-y divide-amber-500/20">
              {/* Create-drafts: brand-new categories not yet on the live list. Publish activates them. */}
              {createDrafts.map(d =>
                canWrite ? (
                  <DraftRowActions
                    key={`new-${d.id}`}
                    entityId={d.id}
                    name={d.name}
                    subtitle={t('categories.drafts.newSubtitle')}
                    updatedAt={d.created_at}
                    editHref={ap(`/admin/categories/${d.id}/edit`, host)}
                    publishPath={`/api/admin/categories/${d.id}`}
                    publishMethod="PATCH"
                    publishBody={{ is_draft: false, is_active: true }}
                    publishConfirm={t('categories.drafts.publishConfirm', { name: d.name })}
                    discardPath={`/api/categories/${d.id}`}
                    discardConfirm={t('categories.drafts.discardConfirm', { name: d.name })}
                    writeScope="categories:write"
                    entityLabel={t('categories.drafts.entity')}
                    lock={locks[d.id]}
                  />
                ) : (
                  <div key={`new-${d.id}`} className="px-4 py-2.5 flex items-center gap-2">
                    <p className="min-w-0 text-sm font-medium text-foreground truncate" title={d.name}>{d.name}</p>
                    <span className="text-xs text-foreground-muted">{t('categories.drafts.new')}</span>
                    <DraftLockBadge lock={locks[d.id]} mine={locks[d.id]?.mine} />
                  </div>
                )
              )}
              {pendingDrafts.map(d =>
                canWrite ? (
                  <DraftRowActions
                    key={d.id}
                    entityId={d.category_id}
                    name={d.title ? `${d.name} · ${d.title}` : d.name}
                    subtitle={d.author ? t('categories.drafts.draftBy', { author: d.author }) : null}
                    updatedAt={d.updated_at}
                    editHref={ap(`/admin/categories/${d.category_id}/edit?draft=${d.id}`, host)}
                    publishPath={`/api/admin/categories/${d.category_id}/publish?draft=${d.id}`}
                    discardPath={`/api/admin/categories/${d.category_id}/draft?draft=${d.id}`}
                    writeScope="categories:write"
                    entityLabel={t('categories.drafts.entity')}
                    lock={locks[d.id]}
                  />
                ) : (
                  <div key={d.id} className="px-4 py-2.5 flex items-center gap-2">
                    <p className="min-w-0 text-sm font-medium text-foreground truncate" title={d.title ? `${d.name} · ${d.title}` : d.name}>{d.title ? `${d.name} · ${d.title}` : d.name}</p>
                    <DraftLockBadge lock={locks[d.id]} mine={locks[d.id]?.mine} />
                  </div>
                )
              )}
            </div>
          </div>
        </details>
  )
}

async function CategoriesListContent({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const q = normalizeQuery(CATEGORIES_ENTITY, resolvedSearchParams)
  const [categories, productCountRows] = await Promise.all([
    queryCategoryTree(q),
    queryMany<{ category_id: string; parent_category_id: string | null; count: string; on_sale: number }>(
      `SELECT p.category_id, c.parent_category_id, COUNT(*) as count, (COUNT(*) FILTER (WHERE NOT p.is_draft))::int AS on_sale
         FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.is_active = true GROUP BY p.category_id, c.parent_category_id`
    ),
  ])

  const productCounts: Record<string, number> = {}
  // What goes off sale with each category: its sub-categories' products too.
  const onSale: Record<string, number> = {}
  productCountRows.forEach(r => {
    productCounts[r.category_id] = parseInt(r.count, 10)
    for (const c of [r.category_id, r.parent_category_id]) if (c) onSale[c] = (onSale[c] ?? 0) + r.on_sale
  })

  return (
    <CategoriesClient
      initialCategories={await localizeForStaff(categories || [], STAFF_CATEGORY_ROW)}
      productCounts={productCounts}
      onSale={onSale}
      initialSearch={q.search || ''}
      initialType={q.level || ''}
      filtered={hasFilters(CATEGORIES_ENTITY, q)}
      backUrl={tabHref('/admin/categories', 'list', resolvedSearchParams, CATEGORY_FIELDS, { aliases: CATEGORY_ALIASES })}
    />
  )
}

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams
  const host = await getHost()
  const tab = sp.tab === 'drafts' ? 'drafts' : isListUrl(sp, CATEGORY_FIELDS, { aliases: CATEGORY_ALIASES }) ? 'list' : 'overview'
  const href = (id: string) => ap(tabHref('/admin/categories', id, sp, CATEGORY_FIELDS, { aliases: CATEGORY_ALIASES }), host)
  const q = normalizeQuery(CATEGORIES_ENTITY, sp)
  const t = await getTranslations('admin.commerce')
  return (
    <PageBody>
      <PageHeader title={t('categories.title')} description={t('categories.description')} />

      <TabActionsHost>
      <div data-tour="categories.tabs">
      <TabLinks
        tabs={[
          { id: 'overview', label: t('categories.tabs.overview'), href: href('overview') },
          { id: 'list', label: t('categories.title'), href: href('list') },
          { id: 'drafts', label: <DraftsTabLabel type="category" />, href: href('drafts') },
        ]}
        value={tab}
        scroll={false}
        actions={
          <>
            <RequireWrite scope="products:write">
              <BrochureButton mode="category" />
            </RequireWrite>
            <Suspense fallback={null}>
              <AddCategoryButton />
            </Suspense>
          </>
        }
      />
      </div>
      <Suspense fallback={null}>
        <TabMemory storageKey="category" tab={tab} explicit={typeof sp.tab === 'string'} />
      </Suspense>

      {tab === 'overview' ? (
        <Suspense fallback={null}>
          <GroupOverview dim="category" />
        </Suspense>
      ) : tab === 'drafts' ? (
        <PageDrafts type="category">
          <Suspense fallback={null}>
            <CategoryPendingDrafts />
          </Suspense>
        </PageDrafts>
      ) : (
        <>
          <Suspense key={JSON.stringify(q)} fallback={<LoadingKpis labels={[t('categories.stats.total'), t('categories.stats.main'), t('categories.labels.subcategories')]} />}>
            <CategoriesStats q={q} />
          </Suspense>

          <div data-tour="categories.filters">
          <ListFilters
            entity="categories"
            fields={CATEGORY_FIELDS}
            aliases={CATEGORY_ALIASES}
            search={CATEGORY_SEARCH}
            noun={t('categories.title')}
            tab="list"
            exportable
          />
          </div>

          <ListBusy>
            <CategoriesListSection resolvedSearchParams={sp} />
          </ListBusy>
        </>
      )}
      </TabActionsHost>
    </PageBody>
  )
}


async function AddCategoryButton() {
  const host = await getHost()
  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  if (!hasScope(role, scopes, 'categories:write')) return null
  const t = await getTranslations('admin.commerce')
  return <TabAction href={ap('/admin/categories/add', host)} icon={<Plus className="w-4 h-4" />} label={t('categories.addNew')} tour="categories.add" />
}

// Keys the table Suspense on the query string so filter changes re-trigger the shimmer while the
// stats + filters above stay mounted.
function CategoriesListSection({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const key = listKey(resolvedSearchParams)
  const t = useTranslations('admin.commerce')
  const order = t('categories.labels.order')
  return (
    <Suspense key={key} fallback={<LoadingTable columns={[t('categories.labels.category'), t('categories.labels.slug'), order, t('categories.labels.status'), t('categories.labels.actions')]} numeric={[order]} />}>
      <div data-tour="categories.table">
        <CategoriesListContent resolvedSearchParams={resolvedSearchParams} />
      </div>
    </Suspense>
  )
}

import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { getTranslations } from 'next-intl/server'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { hasFilters, normalizeQuery, type FilterQuery } from '@jeffi/list-filters'
import { listKey } from '@/lib/admin/list-key'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { Plus } from 'lucide-react'
import { TabAction } from '@/components/admin/channels/ui'
import { headers } from 'next/headers'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
import { hasScope } from '@/lib/auth/scopes'
import { getFilteredCategories } from '@/lib/queries'
import { categoryProductCounts, getCategoriesSummary, queryCategoryTree } from '@/lib/queries/category-list'
import { CATEGORIES_ENTITY } from '@/lib/filters/entities/categories'
import { CATEGORY_ALIASES, CATEGORY_FIELDS, CATEGORY_SEARCH } from '@/lib/filters/fields/categories'
import { queryMany } from '@/lib/shared/db'
import { localizeForStaff } from '@/lib/i18n/content/staff'
import { STAFF_CATEGORY_ROW } from '@/lib/i18n/content/staff-lists'
import CategoriesClient from './CategoriesClient'
import BrochureButton from '@/components/admin/BrochureButton'
import MisassignedProductsBanner from '@/components/admin/MisassignedProductsBanner'
import { Kpi, ListBusy, ListFilters, PageBody, PageHeader, TabActionsHost, TabLinks } from '@/components/admin/kit'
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

async function CategoriesListContent({ resolvedSearchParams }: { resolvedSearchParams: SP }) {
  const q = normalizeQuery(CATEGORIES_ENTITY, resolvedSearchParams)
  const [categories, { productCounts, onSale }] = await Promise.all([queryCategoryTree(q), categoryProductCounts()])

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

      <TabActionsHost keepLine={tab === 'list'}>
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
        <PageDrafts type="category" />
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

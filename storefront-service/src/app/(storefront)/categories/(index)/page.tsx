import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { queryMany } from '@/lib/shared/db'
import CategoryIcon from '@/components/visitor/CategoryIcon'
import { categoryProductCounts } from '@/lib/catalog/storefront-counts'
import { listingMetadata } from '@/lib/catalog/listing-seo'
import { loadPartsPage } from '@/components/visitor/site/code/parts/taxonomy/site-page'
import { setIndexPage } from '@/components/visitor/site/code/parts/taxonomy/context'
import { CATEGORY_LINK, contentLocaleForRequest, localizeRows } from '@/lib/i18n/content/overlay'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.categories')
  return listingMetadata({
    title: t('title'),
    fallbackDescription: t('metaDescription'),
    path: '/categories',
  })
}

async function getAllCategories() {
  const rows = await queryMany('SELECT * FROM categories WHERE is_active = true ORDER BY display_order ASC')
  return localizeRows(rows, await contentLocaleForRequest(), CATEGORY_LINK)
}

/** The built-in page: every top-level category with its subcategories and product counts. */
async function CategoriesIndex() {
  const t = await getTranslations('storefront.categories')
  const tl = await getTranslations('storefront.listing')
  const categories = await getAllCategories()
  const productCounts = await categoryProductCounts()

  const mainCategories = categories.filter(c => !c.parent_category_id)
  const getSubcategories = (parentId: string) => categories.filter(c => c.parent_category_id === parentId)

  return (
    <>
      {/* Page Header */}
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <h1 className="text-3xl md:text-4xl font-bold text-secondary-500 dark:text-foreground mb-2">
            {t('title')}
          </h1>
          <p className="text-foreground-secondary">{t('subtitle')}</p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {mainCategories.map((category, index) => {
            const subcategories = getSubcategories(category.id)
            const totalProducts =
              (productCounts[category.id] || 0) +
              subcategories.reduce((sum, sub) => sum + (productCounts[sub.id] || 0), 0)
            // When the final row (lg 3-col) holds a single orphan card, place it in the middle
            // column so it's centered instead of hanging left.
            const isCenteredOrphan = index === mainCategories.length - 1 && mainCategories.length % 3 === 1

            return (
              <div
                key={category.id}
                className={`bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden hover:shadow-lg transition-shadow${isCenteredOrphan ? ' lg:col-start-2' : ''}`}
              >
                <Link href={`/categories/${category.slug}`} className="block p-4 sm:p-6 group">
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-4">
                      <div className="w-16 h-16 bg-accent-100 rounded-lg flex items-center justify-center group-hover:bg-accent-200 transition-colors">
                        <CategoryIcon
                          iconName={category.icon_name}
                          categoryName={category.name}
                          className="w-8 h-8 text-accent-600 group-hover:text-accent-700"
                        />
                      </div>
                      <div>
                        <h2 className="text-xl font-bold text-foreground group-hover:text-accent-600 dark:group-hover:text-accent-400 transition-colors">
                          {category.name}
                        </h2>
                        {category.tagline && (
                          <p className="text-sm text-foreground-secondary mt-0.5">{category.tagline}</p>
                        )}
                        <p className="text-sm text-foreground-muted mt-1">
                          {tl('productCount', { count: totalProducts })}
                        </p>
                      </div>
                    </div>
                  </div>

                  {category.description && (
                    <p className="text-sm text-foreground-secondary mb-4 line-clamp-2">{category.description}</p>
                  )}

                  {subcategories.length > 0 && (
                    <div className="border-t border-border-default pt-4">
                      <p className="text-xs font-medium text-foreground-muted mb-2">{t('subcategoriesLabel')}</p>
                      <div className="flex flex-wrap gap-2">
                        {subcategories.slice(0, 5).map(sub => (
                          <span
                            key={sub.id}
                            className="text-xs bg-surface-secondary text-foreground-secondary px-2 py-1 rounded"
                          >
                            {sub.name}
                          </span>
                        ))}
                        {subcategories.length > 5 && (
                          <span className="text-xs text-accent-600 dark:text-accent-400 font-medium">
                            {tl('more', { count: subcategories.length - 5 })}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="mt-4 flex items-center text-accent-500 group-hover:text-accent-600 font-semibold text-sm">
                    {tl('browseProducts')}
                    <svg
                      className="w-4 h-4 ms-1 group-hover:translate-x-1 rtl:group-hover:-translate-x-1 transition-transform rtl:-scale-x-100"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                  </div>
                </Link>
              </div>
            )
          })}
        </div>
      </div>
    </>
  )
}

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const sp = await searchParams
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  // The store's Site Builder page when it has one (an AI design lists the categories itself), else the built-in page.
  const sitePage = await loadPartsPage({ audience: 'store', page: 'categories' }, { preview: one(sp.preview), layout: one(sp.layout) }, 'categories_main', ['AllCategories'])
  setIndexPage('categories')
  return <div className="bg-surface min-h-screen">{sitePage.site(sitePage.builtIn ? <CategoriesIndex /> : null) ?? <CategoriesIndex />}</div>
}

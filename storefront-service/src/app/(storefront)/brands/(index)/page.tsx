import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { responsiveImg } from '@/lib/shared/image-url'
import { listBrandsWithCounts } from '@/lib/catalog/storefront-counts'
import { listingMetadata } from '@/lib/catalog/listing-seo'
import { loadPartsPage } from '@/components/visitor/site/code/parts/taxonomy/site-page'
import { setIndexPage } from '@/components/visitor/site/code/parts/taxonomy/context'
import { contentLocaleForRequest, localizeRows } from '@/lib/i18n/content/overlay'
import { BRAND } from '@/lib/i18n/content/entities/catalog'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.brands')
  return listingMetadata({
    title: t('title'),
    fallbackDescription: t('metaDescription'),
    path: '/brands',
  })
}

/** The built-in page: every brand with its logo and product count. */
async function BrandsIndex() {
  const t = await getTranslations('storefront.brands')
  const tl = await getTranslations('storefront.listing')
  const brands = await localizeRows(await listBrandsWithCounts(), await contentLocaleForRequest(), BRAND)

  return (
    <>
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <h1 className="text-3xl md:text-4xl font-bold text-secondary-500 dark:text-foreground mb-2">{t('title')}</h1>
          <p className="text-foreground-secondary">{t('subtitle')}</p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {brands.map(brand => {
            const count = parseInt(brand.product_count, 10)
            return (
              <div
                key={brand.id}
                className="bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden hover:shadow-lg transition-shadow"
              >
                <Link href={`/brands/${brand.slug}`} className="block p-4 sm:p-6 group">
                  <div className="flex items-start gap-4 mb-4">
                    <div className="w-16 h-16 bg-surface-secondary rounded-lg flex items-center justify-center flex-shrink-0 border border-border-default overflow-hidden">
                      {brand.logo_url ? (
                        <img
                          {...responsiveImg(brand.logo_url, '64px')}
                          alt={brand.name}
                          className="w-full h-full object-contain p-1"
                        />
                      ) : (
                        <svg
                          className="w-8 h-8 text-foreground-muted"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={1.5}
                            d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z"
                          />
                        </svg>
                      )}
                    </div>
                    <div>
                      <h2 className="text-xl font-bold text-foreground group-hover:text-accent-600 dark:group-hover:text-accent-400 transition-colors">
                        {brand.name}
                      </h2>
                      {brand.tagline && <p className="text-sm text-foreground-secondary mt-0.5">{brand.tagline}</p>}
                      <p className="text-sm text-foreground-muted mt-1">
                        {tl('productCount', { count })}
                      </p>
                    </div>
                  </div>

                  {brand.description && (
                    <p className="text-sm text-foreground-secondary mb-4 line-clamp-2">{brand.description}</p>
                  )}

                  <div className="flex items-center text-accent-500 group-hover:text-accent-600 font-semibold text-sm">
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

        {brands.length === 0 && (
          <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default p-12 text-center">
            <svg
              className="mx-auto h-24 w-24 text-foreground-muted mb-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1}
                d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A2 2 0 013 12V7a4 4 0 014-4z"
              />
            </svg>
            <h3 className="text-xl font-semibold text-foreground mb-2">{t('none')}</h3>
            <p className="text-foreground-secondary mb-6">{t('checkBack')}</p>
            <Link
              href="/products"
              className="inline-block bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-colors"
            >
              {tl('browseAllProducts')}
            </Link>
          </div>
        )}
      </div>
    </>
  )
}

export default async function BrandsPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const sp = await searchParams
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  // The store's Site Builder page when it has one (an AI design lists the brands itself), else the built-in page.
  const sitePage = await loadPartsPage({ audience: 'store', page: 'brands' }, { preview: one(sp.preview), layout: one(sp.layout) }, 'brands_main', ['AllBrands'])
  setIndexPage('brands')
  return <div className="bg-surface min-h-screen">{sitePage.site(sitePage.builtIn ? <BrandsIndex /> : null) ?? <BrandsIndex />}</div>
}

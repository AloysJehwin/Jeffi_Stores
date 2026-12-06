import { getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { queryMany } from '@/lib/shared/db'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import CategoryOffer, { type OfferCategory } from '@/components/visitor/CategoryOffer'
import { renderSitePage } from '@/components/visitor/site/SitePage'
import { CATEGORY_LINK, contentLocaleForRequest, localizeRows } from '@/lib/i18n/content/overlay'

export default async function AboutPage({ searchParams }: { searchParams: Promise<{ preview?: string; layout?: string }> }) {
  // The store's Site Builder About page when it has one (or its preview); else the built-in one below.
  const site = await renderSitePage({ audience: 'store', page: 'about' }, await searchParams)
  if (site) return site
  const t = await getTranslations('marketing.about')
  const [identity, sourceRows, locale] = await Promise.all([
    getStoreIdentity(),
    queryMany<{
      id: string
      name: string
      slug: string | null
      icon_name: string | null
      parent_category_id: string | null
      display_order: number | null
    }>(
      `SELECT id, name, slug, icon_name, parent_category_id, display_order
         FROM categories WHERE is_active = true
        ORDER BY display_order ASC NULLS LAST, name ASC`
    ).catch(() => []),
    contentLocaleForRequest(),
  ])
  // Names and link slugs in the visitor's language; the slug here is only a link.
  const rows = await localizeRows(sourceRows, locale, CATEGORY_LINK)

  const subsByParent = new Map<string, Array<{ id: string; name: string; slug: string | null }>>()
  for (const r of rows) {
    if (r.parent_category_id) {
      const list = subsByParent.get(r.parent_category_id) ?? []
      list.push({ id: r.id, name: r.name, slug: r.slug })
      subsByParent.set(r.parent_category_id, list)
    }
  }
  const categories: OfferCategory[] = rows
    .filter(r => !r.parent_category_id)
    .map(r => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      icon_name: r.icon_name,
      subcategories: subsByParent.get(r.id) ?? [],
    }))
  return (
    <div className="bg-surface">
      {/* Page Header */}
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <h1 className="text-3xl md:text-4xl font-bold text-secondary-500 dark:text-foreground mb-2">
            {t('title', { store: identity.name })}
          </h1>
          <p className="text-foreground-secondary">{t('subtitle')}</p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-12">
        {/* Main Content */}
        <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default overflow-hidden mb-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 p-4 sm:p-6 lg:p-8">
            {/* Left Content */}
            <div>
              <h2 className="text-2xl font-bold text-foreground mb-6">{t('whoWeAre')}</h2>
              <div className="prose prose-gray dark:prose-invert">
                <p className="text-foreground-secondary mb-4 leading-relaxed">
                  {t('intro', { store: identity.name })}
                </p>
                <p className="text-foreground-secondary mb-4 leading-relaxed">
                  {t('experience')}
                </p>
                <p className="text-foreground-secondary mb-4 leading-relaxed">
                  {t('availability')}
                </p>
              </div>
            </div>

            {/* Right Content - Stats */}
            <div>
              <h2 className="text-2xl font-bold text-foreground mb-6">{t('whyUs')}</h2>
              <div className="space-y-6">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-primary-100 rounded-lg flex items-center justify-center flex-shrink-0">
                    <svg className="w-6 h-6 text-primary-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-1">{t('quality.title')}</h3>
                    <p className="text-foreground-secondary text-sm">
                      {t('quality.body')}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-accent-100 rounded-lg flex items-center justify-center flex-shrink-0">
                    <svg className="w-6 h-6 text-accent-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-1">{t('support.title')}</h3>
                    <p className="text-foreground-secondary text-sm">
                      {t('support.body')}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center flex-shrink-0">
                    <svg className="w-6 h-6 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-1">{t('range.title')}</h3>
                    <p className="text-foreground-secondary text-sm">
                      {t('range.body')}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 bg-purple-100 rounded-lg flex items-center justify-center flex-shrink-0">
                    <svg className="w-6 h-6 text-purple-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                      />
                    </svg>
                  </div>
                  <div>
                    <h3 className="font-semibold text-foreground mb-1">{t('team.title')}</h3>
                    <p className="text-foreground-secondary text-sm">
                      {t('team.body')}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Product Categories */}
        <div className="bg-surface-elevated rounded-lg shadow-sm border border-border-default p-4 sm:p-6 lg:p-8 mb-8">
          <div className="flex items-center gap-3 mb-2">
            <h2 className="text-2xl font-bold text-foreground">{t('offer')}</h2>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-400">
              {t('categoryCount', { count: categories.length })}
            </span>
          </div>
          <p className="text-foreground-secondary text-sm mb-6">{t('offerNote')}</p>
          <CategoryOffer categories={categories} />
          <div className="mt-8 text-center">
            <Link
              href="/categories"
              className="inline-flex items-center gap-2 bg-accent-500 hover:bg-accent-600 text-white px-8 py-3 rounded-lg font-semibold transition-colors"
            >
              {t('viewCategories')}
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          </div>
        </div>

        {/* CTA Section */}
        <div className="bg-gradient-to-r from-primary-600 to-primary-800 rounded-lg shadow-sm p-4 sm:p-6 lg:p-8 text-center text-white">
          <h2 className="text-3xl font-bold mb-4">{t('ctaTitle')}</h2>
          <p className="text-lg mb-6 text-primary-50">{t('ctaBody')}</p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              href="/contact"
              className="bg-accent-500 hover:bg-accent-600 text-white px-8 py-3 rounded-lg font-semibold transition-colors"
            >
              {t('contact')}
            </Link>
            <Link
              href="/products"
              className="bg-surface-elevated text-primary-700 hover:bg-surface-secondary px-8 py-3 rounded-lg font-semibold transition-colors"
            >
              {t('browse')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

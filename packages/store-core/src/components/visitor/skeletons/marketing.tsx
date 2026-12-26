import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'
import { ProductCardSkeleton } from './listing'
import { HomeLayoutSkeleton } from './sections'
import type { LayoutSection } from '@/lib/catalog/homepage-layout'

// About, support and home loading screens, shared by the storefront and the business portal.

type Portal = 'store' | 'business'

const CARD = 'ui-card bg-surface-elevated rounded-lg shadow-sm border border-border-default'

// i18n-keys: storefront.skeleton.about.*
const WHY_US: [string, string][] = [
  ['quality', 'bg-primary-100'],
  ['support', 'bg-accent-100'],
  ['range', 'bg-green-100'],
  ['team', 'bg-purple-100'],
]

/** /about: the store name and the category cards shimmer; the copy is the page's own. */
export function AboutSkeleton() {
  const t = useTranslations('storefront.skeleton.about')
  return (
    <div className="bg-surface" role="status" aria-busy="true" aria-label={t('loading')}>
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <h1 className="ui-heading flex flex-wrap items-center gap-x-3 text-3xl md:text-4xl font-bold text-secondary-500 dark:text-foreground mb-2">
            {t.rich('title', { store: () => <Sk className="inline-block h-9 w-48" /> })}
          </h1>
          <p className="text-foreground-secondary">{t('subtitle')}</p>
        </div>
      </div>
      <div className="container mx-auto px-4 py-12">
        <div className={`${CARD} overflow-hidden mb-8`}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 p-4 sm:p-6 lg:p-8">
            <div>
              <h2 className="ui-heading text-2xl font-bold text-foreground mb-6">{t('whoWeAre')}</h2>
              <p className="text-foreground-secondary mb-4 leading-relaxed">
                {t.rich('intro', { store: () => <Sk className="inline-block h-4 w-28 align-middle" /> })}
              </p>
              <p className="text-foreground-secondary mb-4 leading-relaxed">
                {t('experience')}
              </p>
              <p className="text-foreground-secondary mb-4 leading-relaxed">
                {t('availability')}
              </p>
            </div>
            <div>
              <h2 className="ui-heading text-2xl font-bold text-foreground mb-6">{t('whyUs')}</h2>
              <div className="space-y-6">
                {WHY_US.map(([key, tone]) => (
                  <div key={key} className="flex items-start gap-4">
                    <div className={`w-12 h-12 rounded-lg flex-shrink-0 ${tone}`} />
                    <div>
                      <h3 className="ui-heading font-semibold text-foreground mb-1">{t(`${key}.title`)}</h3>
                      <p className="text-foreground-secondary text-sm">{t(`${key}.body`)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className={`${CARD} p-4 sm:p-6 lg:p-8 mb-8`}>
          <div className="flex items-center gap-3 mb-2">
            <h2 className="ui-heading text-2xl font-bold text-foreground">{t('offer')}</h2>
            <Sk className="h-6 w-24 rounded-full" />
          </div>
          <p className="text-foreground-secondary text-sm mb-6">{t('offerNote')}</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 border border-border-default rounded-xl p-4 bg-surface">
                <span aria-hidden className="sk block w-11 h-11 rounded-lg flex-shrink-0 bg-accent-100 dark:bg-accent-900/30" />
                <div className="flex-1 space-y-1.5">
                  <Sk className="h-4 w-2/3" />
                  <Sk className="h-3 w-1/3" />
                </div>
              </div>
            ))}
          </div>
          <div className="mt-8 text-center">
            <span className="ui-btn inline-flex items-center gap-2 bg-accent-500 text-white px-8 py-3 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold">
              {t('viewCategories')}
            </span>
          </div>
        </div>
        <div className="bg-gradient-to-r from-primary-600 to-primary-800 rounded-lg shadow-sm p-4 sm:p-6 lg:p-8 text-center text-white">
          <h2 className="ui-heading text-3xl font-bold mb-4">{t('ctaTitle')}</h2>
          <p className="text-lg mb-6 text-primary-50">{t('ctaBody')}</p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <span className="ui-btn bg-accent-500 text-white px-8 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold">{t('contact')}</span>
            <span className="ui-btn bg-surface-elevated text-primary-700 px-8 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold">{t('browse')}</span>
          </div>
        </div>
      </div>
    </div>
  )
}

// i18n-keys: storefront.skeleton.support.*
const QUICK_LINKS: Record<Portal, string[]> = {
  store: ['orders', 'account', 'wishlist', 'products', 'categories', 'about'],
  business: ['orders', 'quotes', 'account', 'products', 'categories', 'about'],
}

const LEGAL_LINKS = ['privacy', 'terms', 'returns', 'shipping', 'cancellation', 'warranty', 'faq', 'grievance']

function LinkList({ title, links }: { title: string; links: string[] }) {
  return (
    <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4">
      <h2 className="ui-heading font-bold text-foreground text-sm mb-3">{title}</h2>
      <div className="divide-y divide-border-default">
        {links.map(l => (
          <div key={l} className="flex items-center justify-between py-2 text-sm text-foreground-secondary">
            {l}
            <svg className="w-3.5 h-3.5 text-foreground-muted shrink-0 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </div>
        ))}
      </div>
    </div>
  )
}

/** /support: contact details shimmer; the link lists and headings are the page's own. */
export function SupportSkeleton({ portal = 'store' }: { portal?: Portal }) {
  const t = useTranslations('storefront.skeleton.support')
  return (
    <div className="bg-surface min-h-screen" role="status" aria-busy="true" aria-label={t('loading')}>
      <div className="container mx-auto px-4 py-8 md:py-12">
        <div className="mb-6 md:mb-8">
          <p className="text-accent-500 text-xs font-bold uppercase tracking-widest mb-1">{t('eyebrow')}</p>
          <h1 className="ui-heading text-3xl md:text-4xl font-extrabold text-foreground">{t('title')}</h1>
          <p className="text-foreground-secondary mt-1.5 text-sm">{t('subtitle')}</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8 md:mb-10">
          <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-5 max-md:p-4 space-y-4">
            <h2 className="ui-heading font-bold text-foreground text-sm">{t('contactUs')}</h2>
            {['phone', 'email', 'address'].map(l => (
              <div key={l}>
                <p className="text-xs text-foreground-muted mb-1">{t(l)}</p>
                <Sk className="h-4 w-40 max-w-full" />
              </div>
            ))}
            <div className="pt-1 border-t border-border-default">
              <p className="text-xs text-foreground-muted mb-1.5">{t('hours')}</p>
              <div className="space-y-1.5">
                {[0, 1, 2].map(i => (
                  <div key={i} className="flex justify-between gap-3">
                    <Sk className="h-3 w-16" />
                    <Sk className="h-3 w-20" />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <LinkList title={t('quickLinks')} links={QUICK_LINKS[portal].map(k => t(`links.${k}`))} />
          <LinkList title={t('legalTitle')} links={LEGAL_LINKS.map(k => t(`policies.${k}`))} />
        </div>
        <div className="mb-2">
          <p className="text-accent-500 text-xs font-bold uppercase tracking-widest mb-1">{t('chatEyebrow')}</p>
          <h2 className="ui-heading text-xl md:text-2xl font-extrabold text-foreground mb-4">{t('chatTitle')}</h2>
        </div>
        <Sk className="w-full h-[65vh] min-h-[480px] max-h-[680px] rounded-2xl" />
      </div>
    </div>
  )
}

/** The section-driven home page: the hero, then a product row. */
export function HomeSkeleton() {
  const t = useTranslations('storefront.skeleton.home')
  return (
    <div className="bg-surface" role="status" aria-busy="true" aria-label={t('loading')}>
      <div className="bg-surface px-3 sm:px-6 md:px-8 pt-3 pb-0 md:pt-6 h-[clamp(20rem,60svh,32rem)] sm:h-[clamp(22rem,58svh,34rem)] lg:h-[clamp(24rem,56svh,38rem)]">
        <Sk className="w-full h-full rounded-2xl" />
      </div>
      <section className="py-12 md:py-20 bg-surface-secondary">
        <div className="container mx-auto px-4">
          <div className="flex items-end justify-between mb-7">
            <div className="flex items-center gap-4">
              <div className="w-1 h-10 bg-primary-500 rounded-full" />
              <div className="space-y-2">
                <Sk className="h-2.5 w-20" />
                <Sk className="h-7 md:h-9 w-56 max-w-full" />
              </div>
            </div>
            <Sk className="h-4 w-16" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}

/**
 * The business home renders its own fixed header (signed-in or public); this holds its place.
 * `sections`: the published business homepage's layout; null while none is published.
 */
export function BusinessHomeSkeleton({ sections }: { sections?: LayoutSection[] | null }) {
  return (
    <div className="bg-surface min-h-screen">
      <div className="bg-surface-elevated shadow-sm dark:shadow-none dark:border-b dark:border-border-default fixed top-0 start-0 end-0 z-40 w-full">
        <div className="container mx-auto px-3 sm:px-4">
          <div className="flex items-center justify-between h-16 lg:h-20 gap-2">
            <Sk className="h-8 w-36 rounded-lg" />
            <div className="flex items-center gap-2">
              <Sk className="h-9 w-20 rounded-lg" />
              <Sk className="h-9 w-9 rounded-lg" />
            </div>
          </div>
        </div>
      </div>
      <main className="pt-16 lg:pt-20">
        {sections ? <HomeLayoutSkeleton sections={sections} /> : <HomeSkeleton />}
      </main>
    </div>
  )
}

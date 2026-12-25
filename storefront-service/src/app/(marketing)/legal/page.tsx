import { getLocale, getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { renderUtilityPage } from '@/components/visitor/site/code/parts/utility/site-page'
import { getStoreLegalContext, policyPdfName } from '@/lib/legals/store-policies'
import { shopperPolicies } from '@/lib/i18n/content/site-content'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { getStoreRegion } from '@/lib/region/store-region-server'
import type { Metadata } from 'next'
import { Download } from 'lucide-react'
import SubscriptionsTerms from './SubscriptionsTerms'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const [identity, t] = await Promise.all([getStoreIdentity(), getTranslations('marketing.legal')])
  return {
    title: t('metaTitle', { store: identity.name }),
    description: t('metaDescription', { store: identity.name }),
  }
}

const icons: Record<string, React.ReactNode> = {
  'privacy-policy': (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
    />
  ),
  'terms-and-conditions': (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
    />
  ),
  'return-refund-policy': (
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
  ),
  'shipping-policy': (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4"
    />
  ),
  'cancellation-policy': (
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
  ),
  'warranty-policy': (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"
    />
  ),
  faq: (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
    />
  ),
  'grievance-redressal': (
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.5}
      d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
    />
  ),
}

// The policy list. An AI-designed legal page places it itself (<LegalContent />); a Site Builder legal page holds it in
// its `legal_main` block with the store's own blocks around it (the same layout wraps every policy); otherwise it is
// the page.
export default async function LegalIndexPage({ searchParams }: { searchParams: Promise<{ preview?: string; layout?: string }> }) {
  const [policies, { slug: storeSlug }, region, t] = await Promise.all([shopperPolicies(), getStoreLegalContext(), getStoreRegion(), getTranslations('marketing.legal')])
  const listed = policies.filter(p => !p.unlisted)
  // The PDF links name the page's language: the cached copy is keyed on it.
  const locale = await getLocale()
  const main = (
    <div className="bg-surface min-h-screen">
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <h1 className="ui-heading text-3xl md:text-4xl font-bold text-secondary-500 dark:text-foreground mb-2">
            {t('indexTitle')}
          </h1>
          <p className="text-foreground-secondary text-sm">
            {t('indexIntro')}
          </p>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8 md:py-12">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {listed.map(policy => (
              <div
                key={policy.slug}
                className="ui-card group bg-surface-elevated rounded-xl border border-border-default hover:border-primary-400 hover:shadow-md transition-all duration-200 flex gap-3 items-start"
              >
                <Link href={`/legal/${policy.slug}`} className="flex-1 flex gap-4 items-start p-5 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-primary-50 dark:bg-primary-900/20 flex items-center justify-center shrink-0 group-hover:bg-primary-100 transition-colors">
                    <svg
                      className="w-5 h-5 text-primary-600 dark:text-primary-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      {icons[policy.slug] ?? (
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={1.5}
                          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                        />
                      )}
                    </svg>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h2 className="ui-heading font-bold text-foreground text-sm group-hover:text-primary-600 transition-colors">
                      {policy.title}
                    </h2>
                    <p className="text-xs text-foreground-secondary mt-0.5 leading-relaxed line-clamp-2">
                      {policy.description}
                    </p>
                    <p className="text-xs text-foreground-muted mt-2">{t('updated', { date: policy.lastUpdated })}</p>
                  </div>
                </Link>
                <a
                  href={`/api/legal/${policy.slug}/pdf?locale=${locale}`}
                  download={policyPdfName(storeSlug, policy.slug)}
                  title={t('downloadPdf')}
                  aria-label={t('downloadNamed', { title: policy.title })}
                  className="shrink-0 self-stretch max-md:self-center max-md:h-control max-md:me-2 max-md:rounded-lg max-md:border-s-0 flex items-center justify-center min-w-11 px-3 border-s border-border-default text-foreground-muted hover:text-primary-600 hover:bg-primary-50 dark:hover:bg-primary-900/10 transition-colors rounded-e-xl"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>
            ))}
          </div>

          {/* Razorpay mandates: stores in India only. */}
          {region.isIndia && <SubscriptionsTerms />}

          <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-6 text-center">
            <p className="text-sm text-foreground-secondary mb-3">
              {t('cantFind')}
            </p>
            <Link
              href="/support"
              className="ui-btn inline-flex items-center gap-2 min-h-11 sm:min-h-0 bg-primary-500 hover:bg-primary-600 text-white px-6 py-2.5 rounded-lg font-semibold text-sm transition-colors"
            >
              {t('contactSupport')}
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
  const site = await renderUtilityPage({ audience: 'store', page: 'legal' }, await searchParams, { part: 'LegalContent', core: main, block: { legal_main: main } })
  return site ?? main
}

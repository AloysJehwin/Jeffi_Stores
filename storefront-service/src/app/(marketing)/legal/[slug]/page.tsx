import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { renderUtilityPage } from '@/components/visitor/site/code/parts/utility/site-page'
import { getStoreLegalContext, policyPdfName } from '@/lib/legals/store-policies'
import { shopperPolicyBySlug } from '@/lib/i18n/content/site-content'
import { getStoreIdentity } from '@/lib/catalog/site-controls'
import { withStoreName } from '@/lib/catalog/listing-seo'
import { storeAlternates } from '@/lib/i18n/alternates'
import { translatedLocalesOf } from '@/lib/i18n/content/translated-locales'
import AccountDeletionPanel from '@/components/visitor/account/AccountDeletionPanel'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [policy, identity] = await Promise.all([shopperPolicyBySlug(slug), getStoreIdentity()])
  if (!policy) return {}
  // The policy text is translated per language (store_policy); elsewhere the page is the default-language one.
  return {
    title: withStoreName(policy.title, identity.name),
    description: policy.description,
    alternates: await storeAlternates(`/legal/${policy.slug}`, undefined, await translatedLocalesOf('store_policy', policy.slug)),
  }
}

// One policy; see the legal index page for the Site Builder wrapping.
export default async function PolicyPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ preview?: string; layout?: string }> }) {
  const { slug } = await params
  const [policy, { slug: storeSlug }, t] = await Promise.all([shopperPolicyBySlug(slug), getStoreLegalContext(), getTranslations('marketing.legal')])
  if (!policy) notFound()
  // The PDF link names the page's language: the cached copy is keyed on it.
  const locale = await getLocale()

  const main = (
    <div className="bg-surface min-h-screen">
      <div className="bg-surface-elevated border-b border-border-default">
        <div className="container mx-auto px-4 py-4 sm:py-6 lg:py-8">
          <Link
            href="/legal"
            className="text-xs text-accent-500 hover:text-accent-600 font-semibold inline-flex items-center gap-1 mb-3"
          >
            <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            {t('back')}
          </Link>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0 flex-1">
              <h1 className="ui-heading text-3xl md:text-4xl font-bold text-secondary-500 dark:text-foreground mb-2">
                {policy.title}
              </h1>
              <p className="text-foreground-secondary text-sm">{policy.description}</p>
              <p className="text-foreground-muted text-xs mt-1">{t('lastUpdated', { date: policy.lastUpdated })}</p>
            </div>
            <a
              href={`/api/legal/${policy.slug}/pdf?locale=${locale}`}
              download={policyPdfName(storeSlug, policy.slug)}
              className="ui-btn shrink-0 inline-flex items-center gap-2 bg-primary-500 hover:bg-primary-600 text-white px-4 py-2 rounded-lg font-semibold text-sm transition-colors"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5 5 5-5M12 15V3"
                />
              </svg>
              {t('downloadPdf')}
            </a>
          </div>
        </div>
      </div>

      <div className="container mx-auto px-4 py-8 md:py-12">
        <div className="max-w-6xl mx-auto space-y-4">
          {policy.sections.map((section, i) => (
            <div
              key={i}
              id={section.heading
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/^-|-$/g, '')}
              className="ui-card bg-surface-elevated rounded-xl border border-border-default p-6 scroll-mt-6 [overflow-wrap:anywhere]"
            >
              <h2 className="ui-heading text-base md:text-lg font-bold text-foreground mb-3">{section.heading}</h2>
              {Array.isArray(section.body) ? (
                <ul className="space-y-2">
                  {section.body.map((item, j) => (
                    <li key={j} className="flex gap-2 text-sm text-foreground-secondary leading-relaxed">
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-accent-500 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-foreground-secondary leading-relaxed">{section.body}</p>
              )}
            </div>
          ))}

          {policy.slug === 'account-deletion' && <AccountDeletionPanel />}

          <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-6 text-center">
            <p className="text-xs text-foreground-muted mb-3">{t('questions')}</p>
            <Link
              href="/support"
              className="ui-btn inline-flex items-center gap-2 bg-primary-500 hover:bg-primary-600 text-white px-6 py-2.5 rounded-lg font-semibold text-sm transition-colors"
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

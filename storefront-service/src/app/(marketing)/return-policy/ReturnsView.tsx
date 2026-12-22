import { getLocale, getTranslations } from 'next-intl/server'
import Link from '@/components/i18n/LocaleLink'
import { getStoreLegalContext, getStorePolicyBySlug, policyPdfName } from '@/lib/legals/store-policies'

// The working part of an AI-designed returns page (<ReturnsContent />): how to start a return from the order, where the
// store's return and replacement rules apply, then the store's own return and refund policy with its PDF. The design
// writes the page's heading.

const STEPS = ['open', 'choose', 'follow']

export default async function ReturnsView() {
  const [policy, { slug: storeSlug }, t] = await Promise.all([
    getStorePolicyBySlug('return-refund-policy'), getStoreLegalContext(), getTranslations('marketing.returns'),
  ])
  // The PDF link names the page's language: the cached copy is keyed on it.
  const locale = await getLocale()
  return (
    <div className="container mx-auto px-4 py-6 md:py-10">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-6">
          <h2 className="ui-heading text-base md:text-lg font-bold text-foreground">{t('title')}</h2>
          <ol className="mt-4 grid gap-3 sm:grid-cols-3">
            {/* i18n-keys: marketing.returns.steps.* */}
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-start gap-3">
                <span className="w-7 h-7 shrink-0 rounded-full bg-accent-500 text-white text-sm font-bold flex items-center justify-center">{i + 1}</span>
                <span className="text-sm text-foreground-secondary">{t(`steps.${s}`)}</span>
              </li>
            ))}
          </ol>
          <Link
            href="/account/orders"
            className="ui-btn mt-5 inline-flex items-center justify-center max-sm:w-full min-h-11 sm:min-h-0 bg-accent-500 hover:bg-accent-600 text-white px-6 py-2.5 rounded-lg font-semibold text-sm transition-colors"
          >
            {t('goToOrders')}
          </Link>
        </div>

        {policy?.sections.map((section, i) => (
          <div key={i} className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-6 [overflow-wrap:anywhere]">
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

        {policy && (
          <p className="text-xs text-foreground-muted">
            {t('lastUpdated', { date: policy.lastUpdated })} ·{' '}
            <a
              href={`/api/legal/${policy.slug}/pdf?locale=${locale}`}
              download={policyPdfName(storeSlug, policy.slug)}
              className="relative hit-44 font-semibold text-accent-600 hover:text-accent-700 dark:text-accent-400"
            >
              {t('downloadPdf')}
            </a>
          </p>
        )}
      </div>
    </div>
  )
}

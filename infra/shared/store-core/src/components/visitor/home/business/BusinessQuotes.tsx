'use client'

import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Link from '@/components/i18n/LocaleLink'
import { businessSectionPublic } from '@/lib/catalog/homepage-sections'
import { humanizeLabel } from '@/lib/shared/format'
import { useBusinessHome } from './BusinessHomeProvider'
import { SkeletonBlocks } from './parts'
import type { BusinessSection } from './business-home'

// Same pills as the quotes page.
const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400',
  reviewed: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  negotiating: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
  offer_accepted: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
}

/** Request-a-quote card, and the business's open quotes beside it once signed in. */
export default function BusinessQuotes({ section }: { section: BusinessSection }) {
  const t = useTranslations('storefront.home.business.quotes')
  const ta = useTranslations('account')
  const fmt = useStoreFormatters()
  // i18n-keys: account.quotes.status.*
  const statusLabel = (s: string) => {
    const key = `quotes.status.${s.replace(/_([a-z])/g, (_, c) => c.toUpperCase())}`
    return ta.has(key) ? ta(key) : humanizeLabel(s)
  }
  const { status, data, href } = useBusinessHome()
  const pub = businessSectionPublic(section)
  if (!pub) return null
  const member = status !== 'visitor'
  const items = (data?.quotes?.items ?? []).slice(0, pub.limit)
  const showList = status === 'loading' || items.length > 0

  return (
    <section className="py-12 md:py-16 bg-surface">
      <div className="container mx-auto px-4">
        <div className={`grid gap-5 ${showList ? 'lg:grid-cols-5' : ''}`}>
          <div
            className={`ui-raised relative rounded-2xl overflow-hidden shadow-2xl p-6 sm:p-10 ${showList ? 'lg:col-span-2' : ''}`}
            style={{ background: '#0d0d0d' }}
          >
            <div className="absolute inset-0 bg-gradient-to-br from-accent-500/20 via-transparent to-transparent" />
            <div className="relative z-10 space-y-4">
              <span className="ui-badge inline-flex items-center gap-2 bg-accent-500/20 border border-accent-500/40 text-accent-400 text-[10px] font-black uppercase tracking-[0.18em] px-3 py-1.5 rounded-full w-fit">
                {section.eyebrow ?? t('eyebrow')}
              </span>
              <h2 className="ui-heading text-2xl sm:text-3xl md:text-4xl font-black text-white leading-tight text-balance">
                {section.title ?? t('title')}
              </h2>
              <p className="text-white/60 text-xs sm:text-sm leading-relaxed max-w-md">
                {section.subtitle ?? t('subtitle')}
              </p>
              <Link
                href={href(member ? '/business/quotes/new' : '/business/signin')}
                className="ui-btn inline-flex min-h-12 items-center gap-2 bg-accent-500 hover:bg-accent-400 text-white font-black text-xs sm:text-sm px-5 py-2.5 rounded-xl transition-all shadow-lg shadow-accent-500/25"
              >
                {section.cta_label ?? t('cta')}
                <svg className="w-3.5 h-3.5 rtl:-scale-x-100" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                </svg>
              </Link>
            </div>
          </div>

          {showList && (
            <div className="ui-card lg:col-span-3 bg-surface-elevated rounded-2xl border border-border-default p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="ui-heading text-lg font-bold text-foreground">
                  {t('open')}
                  {data?.quotes && (
                    <span className="ms-2 text-sm font-semibold text-foreground-muted">{data.quotes.open}</span>
                  )}
                </h3>
                <Link
                  href={href('/business/quotes')}
                  className="text-sm text-accent-500 hover:text-accent-400 font-semibold whitespace-nowrap transition-colors"
                >
                  {t('viewAll')}
                </Link>
              </div>
              <div className="space-y-2">
                {status === 'loading' ? (
                  <SkeletonBlocks count={Math.min(pub.limit, 3)} className="h-16" />
                ) : (
                  items.map(q => (
                    <Link
                      key={q.id}
                      href={href(`/business/quotes/${q.id}`)}
                      className="flex items-center justify-between gap-3 rounded-xl border border-border-default px-4 py-3 hover:border-accent-500 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{q.rfqNumber}</p>
                        <p className="text-xs text-foreground-muted">
                          {t('itemsOn', { count: q.itemCount, date: fmt.date(q.createdAt) })}
                        </p>
                      </div>
                      <span
                        className={`ui-badge px-2 py-0.5 text-xs font-semibold rounded-full shrink-0 ${STATUS_STYLES[q.status] || STATUS_STYLES.pending}`}
                      >
                        {statusLabel(q.status)}
                      </span>
                    </Link>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

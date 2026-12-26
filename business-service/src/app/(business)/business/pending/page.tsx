'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { bp } from '@/lib/shared/business-path'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

export default function BusinessPendingPage() {
  const t = useTranslations('business.pending')
  const tAbroad = useTranslations('business.abroad')
  const isIndia = useStoreIsIndia()
  const config = useStoreConfig()
  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-4 py-12">
      <div className="max-w-lg w-full text-center">
        <div className="w-20 h-20 bg-yellow-100 dark:bg-yellow-900/30 rounded-full flex items-center justify-center mx-auto mb-6">
          <svg
            className="w-10 h-10 text-yellow-600 dark:text-yellow-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.5}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>

        <h1 className="ui-heading text-2xl font-bold text-foreground mb-3">{t('title')}</h1>
        <p className="text-foreground-secondary leading-relaxed mb-6">
          {t.rich('body', {
            name: chunks => chunks,
            store: config.identity.name,
            b: chunks => <strong>{chunks}</strong>,
          })}
        </p>

        <div className="ui-card bg-surface-elevated rounded-lg border border-border-default p-5 max-md:p-4 mb-8 text-start">
          <h2 className="ui-heading text-sm font-semibold text-foreground mb-3">{t('next')}</h2>
          <ol className="space-y-3">
            {[isIndia ? t('steps.review') : tAbroad('pending.review'), t('steps.email'), t('steps.signIn')].map((item, i) => (
              <li key={i} className="flex items-start gap-3 text-sm text-foreground-secondary">
                <span className="w-5 h-5 rounded-full bg-accent-100 dark:bg-accent-900/40 text-accent-700 dark:text-accent-300 flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                  {i + 1}
                </span>
                {item}
              </li>
            ))}
          </ol>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/"
            className="ui-btn px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-2 bg-accent-500 text-white font-semibold rounded-lg hover:bg-accent-600 transition-colors text-sm"
          >
            {t('browse')}
          </Link>
          <Link
            href={bp('/business/signin')}
            className="ui-btn px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 border border-border-default text-foreground-secondary rounded-lg hover:bg-surface-secondary transition-colors text-sm font-medium"
          >
            {t('signInAgain')}
          </Link>
        </div>
      </div>
    </div>
  )
}

'use client'

// The form starts empty, so its loading screen is the page itself (a client one, for the store's currency sign).
import { useTranslations } from 'next-intl'
import BusinessAccountMobileHeader from '@/components/business/AccountMobileHeader'
import { useStoreCurrency } from '@/components/business/store-money'

const INPUT = 'w-full min-h-11 max-md:min-h-control px-3 py-2 text-sm rounded-lg border border-border-default bg-surface text-foreground-muted'
const LABEL = 'block text-xs font-medium text-foreground-secondary mb-1'

export default function Loading() {
  const t = useTranslations('business')
  const tc = useTranslations('common')
  const { symbol } = useStoreCurrency()
  return (
    <>
    <BusinessAccountMobileHeader />
    <div className="container mx-auto px-4 py-4 sm:py-6">
    <div className="max-w-3xl space-y-5" role="status" aria-busy="true" aria-label={t('quotes.new.loading')}>
      <div className="hidden lg:flex items-center gap-2 text-sm text-foreground-secondary">
        <span className="text-accent-500">{t('quote.myQuotes')}</span>
        <span>/</span>
        <span className="text-foreground">{t('quotes.new.crumb')}</span>
      </div>

      <h1 className="text-xl font-bold text-foreground">{t('quotes.new.title')}</h1>

      <div className="bg-surface-elevated border border-border-default rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-2 sm:py-4 min-h-[3.75rem] sm:min-h-0 border-b border-border-default flex items-center justify-between gap-3">
          <h2 className="text-xs font-semibold text-foreground-muted uppercase tracking-wide">{t('quotes.new.items')}</h2>
          <span className="text-xs font-semibold text-accent-500">{t('quotes.new.addItem')}</span>
        </div>
        <div className="p-4 space-y-3">
          <span className="text-xs font-semibold text-foreground-muted">{t('quotes.new.itemNumber', { number: 1 })}</span>
          <div>
            <span className={LABEL}>{t('quotes.new.description')}</span>
            <div className={INPUT}>{t('quotes.new.descriptionPlaceholder')}</div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <span className={LABEL}>{t('quotes.new.quantity')}</span>
              <div className={`${INPUT} text-foreground`}>1</div>
            </div>
            <div className="sm:col-span-3">
              <span className={LABEL}>
                {t.rich('quotes.new.targetPrice', { hint: chunks => <span className="text-foreground-muted font-normal">{chunks}</span>, currency: symbol })}
              </span>
              <div className={INPUT}>{t('quotes.new.targetPlaceholder')}</div>
              <p className="text-xs text-foreground-muted mt-1">{t('quotes.new.maxDiscount')}</p>
            </div>
          </div>
          <div>
            <span className={LABEL}>
              {t.rich('quotes.new.notes', { hint: chunks => <span className="text-foreground-muted font-normal">{chunks}</span> })}
            </span>
            <div className={INPUT}>{t('quotes.new.notesPlaceholder')}</div>
          </div>
        </div>
      </div>

      <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
        <span className="block text-xs font-semibold text-foreground-muted uppercase tracking-wide mb-3">
          {t.rich('quotes.new.overallNotes', { hint: chunks => <span className="font-normal normal-case text-foreground-muted">{chunks}</span> })}
        </span>
        <div className={`${INPUT} h-[4.75rem]`}>{t('quotes.new.overallPlaceholder')}</div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <span className="w-full sm:w-auto min-h-11 max-md:min-h-control inline-flex items-center justify-center px-6 py-2.5 max-md:py-2 bg-accent-500 text-white text-sm font-semibold rounded-lg">{t('quotes.new.submit')}</span>
        <span className="w-full sm:w-auto min-h-11 max-md:min-h-control inline-flex items-center justify-center px-6 py-2.5 max-md:py-1.5 border border-border-default text-sm font-medium rounded-lg">{tc('actions.cancel')}</span>
      </div>
    </div>
    </div>
    </>
  )
}

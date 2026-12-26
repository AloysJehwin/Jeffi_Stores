import { useTranslations } from 'next-intl'
import { Sk } from '@/components/admin/kit/skeleton'

const CARD = 'bg-surface-elevated rounded-lg shadow-md p-4 sm:p-6'

export default function ConfirmationSkeleton() {
  const t = useTranslations('checkout')
  return (
    <div className="bg-surface min-h-screen py-12" role="status" aria-busy="true" aria-label={t('confirmation.loading')}>
      <div className="container mx-auto px-4">
        <div className="bg-green-50 dark:bg-green-900/30 border-2 border-green-200 dark:border-green-800 rounded-lg p-4 sm:p-6 lg:p-8 mb-8 text-center">
          <div className="flex justify-center mb-4">
            <svg className="w-16 h-16 text-green-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M8.5 12.5l2.5 2.5 5-5" />
            </svg>
          </div>
          <h1 className="ui-heading text-3xl font-bold text-foreground mb-2">{t('confirmation.confirmedTitle')}</h1>
          <p className="text-foreground-secondary mb-4">{t('confirmation.thankYou')}</p>
          <div className="bg-surface-elevated rounded-lg p-4 inline-block">
            <p className="text-sm text-foreground-secondary mb-1">{t('confirmation.orderNumber')}</p>
            <Sk className="h-8 w-40" />
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
          <div className="lg:col-span-2">
            <div className={`${CARD}`}>
              <h2 className="ui-heading text-xl font-bold text-foreground mb-4">{t('confirmation.orderSummary')}</h2>
              <div className="space-y-4 mb-6">
                {[0, 1].map(i => (
                  <div key={i} className="flex justify-between items-center gap-4 pb-4 border-b border-border-default last:border-b-0">
                    <div className="flex-1 space-y-1.5">
                      <Sk className="h-5 w-3/5" />
                      <Sk className="h-4 w-24" />
                      <Sk className="h-4 w-32" />
                    </div>
                    <Sk className="h-5 w-20" />
                  </div>
                ))}
              </div>
              <div className="border-t-2 border-border-default pt-4">
                <div className="flex justify-between items-center">
                  <span className="text-lg font-bold text-foreground">{t('confirmation.total')}</span>
                  <Sk className="h-8 w-28" />
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-6">
            <div className={`${CARD}`}>
              <h2 className="ui-heading text-xl font-bold text-foreground mb-4">{t('confirmation.shippingAddress')}</h2>
              <div className="space-y-2">
                <Sk className="h-4 w-3/5" />
                <Sk className="h-4 w-1/2" />
                <Sk className="h-4 w-36 mt-3" />
              </div>
            </div>

            <div className={`${CARD}`}>
              <h2 className="ui-heading text-xl font-bold text-foreground mb-4">{t('confirmation.orderStatus')}</h2>
              <div className="flex flex-wrap items-center gap-3">
                <Sk className="h-10 w-28 rounded-full" />
                <span className="flex items-center gap-1 text-foreground-secondary">
                  {t.rich('confirmation.placedOnSkeleton', { slot: () => <Sk className="inline-block h-4 w-40" /> })}
                </span>
              </div>
            </div>

            <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-4">
              <p className="text-blue-900 dark:text-blue-300 text-sm">{t('confirmation.emailSent')}</p>
            </div>

            <div className="flex flex-col gap-3">
              <span className="bg-accent-600 text-white px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1.5 rounded-lg text-center font-semibold">{t('confirmation.viewAllOrders')}</span>
              <span className="ui-btn bg-surface-elevated text-foreground-secondary px-6 py-3 max-md:inline-flex max-md:items-center max-md:justify-center max-md:min-h-control max-md:py-1 rounded-lg border-2 border-border-secondary text-center font-semibold">
                {t('confirmation.continueShopping')}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

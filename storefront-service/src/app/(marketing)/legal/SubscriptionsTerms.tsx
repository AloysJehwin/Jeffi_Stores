import { useTranslations } from 'next-intl'
import { formatMoney } from '@jeffi/i18n'
import Link from '@/components/i18n/LocaleLink'

// The auto-debit terms on /legal; its loading screen shows the same copy.
export default function SubscriptionsTerms() {
  const t = useTranslations('marketing.legal.subscriptions')
  return (
    <section
      id="subscriptions"
      className="ui-card bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-6 scroll-mt-24"
    >
      <h2 className="ui-heading font-bold text-foreground text-base mb-2">{t('title')}</h2>
      <ul className="list-disc pl-5 space-y-1.5 text-sm text-foreground-secondary">
        <li>{t('renew', { amount: formatMoney(15000, { fractionDigits: 0 }) })}</li>
        <li>{t('cancel')}</li>
        <li>{t('digital')}</li>
        <li>{t('physical')}</li>
        <li>{t('mandate')}</li>
      </ul>
      <p className="text-xs text-foreground-muted mt-3">
        {t('fullTerms')}{' '}
        <Link href="/legal/terms-and-conditions" className="relative hit-44 text-primary-600 hover:underline">
          {t('terms')}
        </Link>{' '}
        ·{' '}
        <Link href="/legal/return-refund-policy" className="relative hit-44 text-primary-600 hover:underline">
          {t('returns')}
        </Link>
      </p>
    </section>
  )
}

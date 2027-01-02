'use client'

import { useTranslations } from 'next-intl'
import { Card } from '../dashboard/_components/Card'
import { Rise, noteCls } from './ui'

// The wizard's Bank step outside India, "How you'll get paid": no payout account and no penny drop. Customers pay
// by the manual methods the owner sets up once the store is live (a bank transfer, PayPal or Wise), straight to the
// owner, who confirms each payment in the store's admin. Card payments come later.

const METHODS = ['bankTransfer', 'paypal', 'wise'] as const

export default function PayoutsStep() {
  const t = useTranslations('controller.ecom')
  return (
    <div className="space-y-4">
      <Rise i={0}>
        <Card title={t('onboard.intl.payouts.title')}>
          <p className="text-sm text-foreground-secondary">{t('onboard.intl.payouts.body')}</p>
          <ul className="mt-4 space-y-3">
            {/* i18n-keys: controller.ecom.onboard.intl.payouts.methods.* */}
            {METHODS.map(m => (
              <li key={m} className="rounded-xl org-chrome p-4">
                <div className="text-sm font-semibold text-foreground">{t(`onboard.intl.payouts.methods.${m}.label`)}</div>
                <p className="mt-1 text-xs text-foreground-muted">{t(`onboard.intl.payouts.methods.${m}.body`)}</p>
              </li>
            ))}
          </ul>
        </Card>
      </Rise>
      <Rise i={1}>
        <div className={`${noteCls} bg-surface-elevated`}>
          <div className="font-semibold text-foreground">{t('onboard.intl.payouts.confirmTitle')}</div>
          <p className="mt-1 text-foreground-secondary">{t('onboard.intl.payouts.confirmBody')}</p>
        </div>
      </Rise>
    </div>
  )
}

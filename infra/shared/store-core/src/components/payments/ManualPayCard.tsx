'use client'

import { Wallet } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useManualPay } from './ManualPayClient'

/** The order page's way to the pay screen while a manual-method payment (PayPal, Wise…) is not yet confirmed. */
export default function ManualPayCard({ orderId, href, headers }: { orderId: string; href: string; headers?: Record<string, string> }) {
  const t = useTranslations('checkout')
  const f = useStoreFormatters()
  const { view } = useManualPay(orderId, headers)
  if (!view?.method) return null
  const { proof, order, method } = view
  const review = proof?.status === 'pending'
  if (!review && !view.canSubmit) return null
  const rejected = proof?.status === 'rejected'
  const text = review
    ? t('bankTransfer.card.review')
    : rejected
      ? t('bankTransfer.card.rejected', { reason: proof?.rejectReason ?? '' })
      : t('manualPay.card.waiting', { amount: f.money(order.total), method: method.name })
  return (
    <div className="ui-card flex flex-col gap-3 rounded-xl border border-border-default bg-surface-elevated p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <Wallet className="mt-0.5 h-5 w-5 shrink-0 text-foreground-muted" aria-hidden />
        <div className="min-w-0">
          <p className="ui-heading break-words text-sm font-semibold text-foreground">{method.name}</p>
          <p className={`break-words text-sm ${rejected ? 'text-red-600 dark:text-red-400' : 'text-foreground-secondary'}`}>{text}</p>
        </div>
      </div>
      <LocaleLink
        href={href}
        className={`ui-btn inline-flex min-h-11 max-md:min-h-control max-md:py-1.5 max-md:leading-tight max-md:text-center shrink-0 items-center justify-center rounded-lg px-4 text-sm font-semibold ${
          review ? 'border border-border-default text-foreground hover:bg-surface-secondary' : 'bg-accent-500 text-white hover:bg-accent-600'
        }`}
      >
        {review ? t('bankTransfer.card.details') : rejected ? t('manualPay.card.resend') : t('manualPay.card.send')}
      </LocaleLink>
    </div>
  )
}

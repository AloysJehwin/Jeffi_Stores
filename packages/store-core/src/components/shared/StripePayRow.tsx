'use client'

import { useEffect, useRef, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { openHostedCheckout, useHostedAvailable, type HostedCheckoutOpts } from './hosted-pay'

// Card payment through the store's own Stripe account, for a store outside India with the platform switch on. A row in
// the look of the payment picker; the shopper pays on Stripe's page and the order is made when Stripe confirms it.

/** Whether this store offers Stripe now. Asked only abroad: an Indian store never shows it. */
export const useStripeAvailable = (abroad: boolean): boolean => useHostedAvailable('stripe', abroad)

/** Opens Stripe's page for a signed checkout draft; the error text when it can't. */
export const openStripeCheckout = (opts: HostedCheckoutOpts): Promise<string | null> => openHostedCheckout('stripe', opts)

/** On the orders list, back from Stripe or PayPal before the order was made: says so, and looks again for half a minute. */
export function PaymentOnItsWay({ refresh }: { refresh: () => void }) {
  const t = useTranslations('checkout.stripe')
  const [on, setOn] = useState(false)
  const look = useRef(refresh)
  look.current = refresh
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('payment') !== 'processing') return
    setOn(true)
    let left = 6
    const timer = setInterval(() => {
      if (left-- <= 0) return clearInterval(timer)
      look.current()
    }, 5000)
    return () => clearInterval(timer)
  }, [])
  if (!on) return null
  return (
    <p role="status" className="mb-4 rounded-lg border border-accent-500/40 bg-accent-50 p-3 text-sm text-foreground dark:bg-accent-900/30">
      {t('processing')}
    </p>
  )
}

export default function StripePayRow({ checked, onSelect, name, compact }: { checked: boolean; onSelect: () => void; name?: string; compact?: boolean }) {
  const t = useTranslations('checkout.stripe')
  return (
    <label
      data-testid="stripe-pay-row"
      className={`flex cursor-pointer items-center rounded-lg border-2 transition-colors ${compact ? 'gap-3 p-3' : 'gap-4 p-4'} ${
        checked ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/30' : 'border-border-default hover:border-border-secondary'
      }`}
    >
      <input type="radio" name={name ?? 'pay-stripe'} value="stripe" checked={checked} onChange={onSelect} className="h-4 w-4 shrink-0 text-accent-600 focus:ring-accent-500" />
      <span className="min-w-0 flex-1">
        <span className={`block font-semibold text-foreground ${compact ? 'text-sm' : 'text-sm sm:text-base'}`}>{t('title')}</span>
        <span className={`block text-foreground-secondary ${compact ? 'text-xs' : 'text-xs sm:text-sm'}`}>{t('hint')}</span>
      </span>
      <CreditCard className="h-6 w-6 shrink-0 text-accent-500" aria-hidden />
    </label>
  )
}

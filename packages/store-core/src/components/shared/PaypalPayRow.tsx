'use client'

import { useEffect, useState } from 'react'
import { Wallet } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { openHostedCheckout, useHostedAvailable, type HostedCheckoutOpts } from './hosted-pay'

// Payment through the store's own PayPal account, for a store outside India with the platform switch on. A row in the
// look of the payment picker; the shopper approves on PayPal's page and the payment is taken when they come back.

/** Whether this store offers PayPal now. Asked only abroad. */
export const usePaypalAvailable = (abroad: boolean): boolean => useHostedAvailable('paypal', abroad)

/** Opens PayPal's page for a signed checkout draft; the error text when it can't. */
export const openPaypalCheckout = (opts: HostedCheckoutOpts): Promise<string | null> => openHostedCheckout('paypal', opts)

/** Back at checkout after PayPal declined the payment: says so; the cart is untouched. */
export function PaypalDeclined() {
  const t = useTranslations('checkout.paypal.errors')
  const [on, setOn] = useState(false)
  useEffect(() => {
    setOn(new URLSearchParams(window.location.search).get('payment') === 'declined')
  }, [])
  if (!on) return null
  return (
    <p role="alert" data-testid="paypal-declined" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
      {t('declined')}
    </p>
  )
}

export default function PaypalPayRow({ checked, onSelect, name, compact }: { checked: boolean; onSelect: () => void; name?: string; compact?: boolean }) {
  const t = useTranslations('checkout.paypal')
  return (
    <label
      data-testid="paypal-pay-row"
      className={`flex cursor-pointer items-center rounded-lg border-2 transition-colors ${compact ? 'gap-3 p-3' : 'gap-4 p-4'} ${
        checked ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/30' : 'border-border-default hover:border-border-secondary'
      }`}
    >
      <input type="radio" name={name ?? 'pay-paypal'} value="paypal" checked={checked} onChange={onSelect} className="h-4 w-4 shrink-0 text-accent-600 focus:ring-accent-500" />
      <span className="min-w-0 flex-1">
        <span className={`block font-semibold text-foreground ${compact ? 'text-sm' : 'text-sm sm:text-base'}`}>{t('title')}</span>
        <span className={`block text-foreground-secondary ${compact ? 'text-xs' : 'text-xs sm:text-sm'}`}>{t('hint')}</span>
      </span>
      <Wallet className="h-6 w-6 shrink-0 text-accent-500" aria-hidden />
    </label>
  )
}

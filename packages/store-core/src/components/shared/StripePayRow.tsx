'use client'

import { useEffect, useRef, useState } from 'react'
import { CreditCard } from 'lucide-react'
import { useTranslations } from 'next-intl'

// Card payment through the store's own Stripe account, for a store outside India with the platform switch on. A row in
// the look of the payment picker; the shopper pays on Stripe's page and the order is made when Stripe confirms it.

/** Whether this store offers Stripe now. Asked only abroad: an Indian store never shows it. */
export function useStripeAvailable(abroad: boolean): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!abroad) return
    let live = true
    fetch('/api/stripe/status', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (live) setOn(d?.available === true)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [abroad])
  return abroad && on
}

/** Opens Stripe's page for a signed checkout draft; the error text when it can't. */
export async function openStripeCheckout(opts: { draftToken: string; ordersPath: string; cancelPath: string; locale?: string; headers?: Record<string, string> }): Promise<string | null> {
  const res = await fetch('/api/stripe/checkout', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) },
    body: JSON.stringify({ draftToken: opts.draftToken, ordersPath: opts.ordersPath, cancelPath: opts.cancelPath, locale: opts.locale }),
  }).catch(() => null)
  const data = res ? await res.json().catch(() => ({})) : {}
  if (res?.ok && typeof data.url === 'string') {
    window.location.assign(data.url)
    return null
  }
  return typeof data.error === 'string' ? data.error : ''
}

/** On the orders list, back from Stripe before its webhook made the order: says so, and looks again for half a minute. */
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

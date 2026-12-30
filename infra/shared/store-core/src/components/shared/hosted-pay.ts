'use client'

import { useEffect, useState } from 'react'

// What a payment on the company's own page shares, Stripe's or PayPal's: whether the store offers it now, and opening
// that page for a signed checkout draft. The order is made on the server once the company confirms the payment.

export type HostedChoice = 'stripe' | 'paypal'

export const isHosted = (v: unknown): v is HostedChoice => v === 'stripe' || v === 'paypal'

/** Whether this store offers the method now. Asked only abroad: an Indian store never shows it. */
export function useHostedAvailable(kind: HostedChoice, abroad: boolean): boolean {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (!abroad) return
    let live = true
    fetch(`/api/${kind}/status`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (live) setOn(d?.available === true)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [kind, abroad])
  return abroad && on
}

export interface HostedCheckoutOpts {
  draftToken: string
  ordersPath: string
  cancelPath: string
  locale?: string
  headers?: Record<string, string>
}

/** Opens the company's page for a signed checkout draft; the error text when it can't (null once it left). */
export async function openHostedCheckout(kind: HostedChoice, opts: HostedCheckoutOpts): Promise<string | null> {
  const res = await fetch(`/api/${kind}/checkout`, {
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

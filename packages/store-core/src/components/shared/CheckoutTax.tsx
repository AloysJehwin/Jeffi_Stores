'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { priceNote, taxLineName } from '@jeffi/i18n'
import Link from '@/components/i18n/LocaleLink'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { CheckoutTax } from '@/lib/shared/order-tax'

// The tax of a store abroad that charges its own (Settings > Taxes), before an order exists. An Indian store and one
// that charges none ask nothing and show nothing.

export type { CheckoutTax }

export interface TaxedOrder {
  /** Goods with their product, services without one. */
  lines: { productId?: string | null; amount: number }[]
  discount?: number
  business?: number
  shipping?: number
  country?: string | null
  state?: string | null
}

const NONE: CheckoutTax = { lines: [], added: 0, included: true, pending: false }

/**
 * The tax of this order, asked again on every change; `null` while there is nothing to ask for (no address yet). A form
 * someone types into waits a moment (`wait`, in ms) before it asks.
 */
export function useCheckoutTax(order: TaxedOrder | null, { url = '/api/checkout/tax', wait = 0 } = {}): CheckoutTax {
  const region = useStoreConfig().region
  const asked = region?.isIndia === false && region.taxRegime === 'simple' && order?.lines.length ? JSON.stringify(order) : ''
  const [answer, setAnswer] = useState<{ asked: string; tax: Omit<CheckoutTax, 'pending'> | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!asked) return
    const request = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = () =>
      fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: asked, signal: request.signal })
        .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then(d => setAnswer({ asked, tax: d.tax ?? null }))
        .catch(() => {
          if (!request.signal.aborted) timer = setTimeout(() => setAttempt(n => n + 1), 3000)
        })
    if (wait) timer = setTimeout(ask, wait)
    else ask()
    return () => {
      request.abort()
      clearTimeout(timer)
    }
  }, [asked, attempt, url, wait])
  const included = region?.pricesIncludeTax !== false
  return useMemo(() => {
    if (!asked) return NONE
    if (answer?.asked !== asked) return { ...NONE, included, pending: !included }
    return answer.tax ? { ...answer.tax, pending: false } : NONE
  }, [answer, asked, included])
}

/** Rows of an order summary: above the total the tax that comes on top, below it the tax the prices hold. */
export function TaxRows({ tax, place }: { tax: CheckoutTax | null; place: 'above' | 'below' }) {
  const t = useTranslations('common.tax')
  const locale = useLocale()
  const { money } = useStoreFormatters()
  if (!tax || (place === 'above') === tax.included) return null
  if (tax.pending) return <p className="animate-pulse text-sm text-foreground-muted">{t('working')}</p>
  return (
    <>
      {tax.lines.map(line => (
        <div key={`${line.name} ${line.rate}`} className={place === 'above' ? 'flex justify-between gap-3 text-foreground-secondary' : 'mt-1 flex justify-between gap-3 text-xs text-foreground-muted'}>
          <span>{place === 'above' ? taxLineName(line, locale) : t('including', { tax: taxLineName(line, locale) })}</span>
          <span className="shrink-0 whitespace-nowrap">{money(line.amount)}</span>
        </div>
      ))}
    </>
  )
}

/**
 * Beside a price abroad: that it holds the tax, or with `onTop` that checkout adds it, and in Europe that delivery is
 * extra, linked to the shipping policy. `digital` goods aren't delivered; `plain` leaves the link out, inside a card.
 */
export function TaxNote({ className, onTop = false, digital = false, plain = false }: { className?: string; onTop?: boolean; digital?: boolean; plain?: boolean }) {
  const t = useTranslations('common.tax')
  const { region, deliveryExtra, storefrontOrigin } = useStoreConfig()
  const note = priceNote(region, { onTop, delivery: !!deliveryExtra && !digital })
  if (!note) return null
  return (
    <p className={className}>
      {t.rich(note, {
        link: words =>
          plain ? words : (
            // The business host has no /legal pages; they live on the store's storefront.
            <Link href={`${storefrontOrigin ?? ''}/legal/shipping-policy`} prefetch={false} className="underline underline-offset-2 hover:no-underline">
              {words}
            </Link>
          ),
      })}
    </p>
  )
}

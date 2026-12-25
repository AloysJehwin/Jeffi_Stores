'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { TaxLine } from '@jeffi/gst'
import { taxLineName } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// The tax of a store abroad that charges its own (Settings > Taxes), before an order exists. An Indian store and one
// that charges none ask nothing and show nothing.

export interface CheckoutTax {
  lines: TaxLine[]
  /** What the total rises by: 0 when the prices hold the tax. */
  added: number
  included: boolean
  /** Prices leave the tax out and it isn't known yet: the total is not final. */
  pending: boolean
}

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

/** The tax an order was charged, for TaxRows; null for an Indian order, whose tax is GST. */
export const orderTax = (lines: TaxLine[] | null | undefined, included: boolean | null | undefined): CheckoutTax | null =>
  lines ? { lines, added: 0, included: included !== false, pending: false } : null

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
        <div key={`${line.name} ${line.rate}`} className={place === 'above' ? 'flex justify-between text-foreground-secondary' : 'mt-1 flex justify-between text-xs text-foreground-muted'}>
          <span>{place === 'above' ? taxLineName(line, locale) : t('including', { tax: taxLineName(line, locale) })}</span>
          <span>{money(line.amount)}</span>
        </div>
      ))}
    </>
  )
}

/** Beside a price abroad: that it holds the tax, or with `onTop` that checkout adds it. */
export function TaxNote({ className, onTop = false }: { className?: string; onTop?: boolean }) {
  const t = useTranslations('common.tax')
  const region = useStoreConfig().region
  if (region?.isIndia !== false || region.taxRegime !== 'simple') return null
  if (region.pricesIncludeTax === false && !onTop) return null
  return <p className={className}>{region.pricesIncludeTax === false ? t('atCheckout') : t('included')}</p>
}

'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { TIME_ZONE, zonedToday, type Formatters } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// Fast (same-day / next-day) delivery at checkout and on orders. The quote comes from /api/shipping/same-day;
// the order routes re-quote it, so a stale choice is refused there (409 sameDayUnavailable).

export type FastSpeed = 'same_day' | 'next_day'

export interface FastQuote {
  speed: FastSpeed
  charge: number
  promiseAt: string
  cutoffAt: string
}

export interface FastQuoteItem {
  productId?: string | null
  variantId?: string | null
  subVariantId?: string | null
  quantity: number
  buyUnit?: string | null
}

/** YYYY-MM-DD on the store's clock. */
const storeDay = (zone: string, at: string | number) => zonedToday(zone, new Date(at))

/** Live fast-delivery quote for a pincode and cart; `chosen` falls back to false when the offer goes away. */
export function useFastDelivery(input: { pin?: string | null; items: FastQuoteItem[]; isCod: boolean; skip?: boolean }) {
  const [quote, setQuote] = useState<FastQuote | null>(null)
  const [chosen, setChosen] = useState(false)
  const [nonce, setNonce] = useState(0)
  const items = input.items.filter(i => i.productId && i.quantity > 0)
  const key = JSON.stringify(items)

  useEffect(() => {
    const pin = input.pin ?? ''
    if (input.skip || !/^\d{6}$/.test(pin) || !items.length) {
      setQuote(null)
      return
    }
    let live = true
    fetch('/api/shipping/same-day', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ destinationPin: pin, cartItems: items, isCod: input.isCod }),
    })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (live) setQuote(d?.available ? { speed: d.speed === 'same_day' ? 'same_day' : 'next_day', charge: Number(d.charge), promiseAt: d.promiseAt, cutoffAt: d.cutoffAt } : null)
      })
      .catch(() => live && setQuote(null))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input.pin, key, input.isCod, input.skip, nonce])

  // The offer ends at the cut-off even while the page stays open.
  useEffect(() => {
    if (!quote) {
      setChosen(false)
      return
    }
    const ms = Date.parse(quote.cutoffAt) - Date.now()
    if (!(ms > 0)) {
      setQuote(null)
      return
    }
    const id = setTimeout(() => setQuote(null), Math.min(ms, 2_000_000_000))
    return () => clearTimeout(id)
  }, [quote])

  return {
    quote,
    chosen: chosen && !!quote,
    choose: setChosen,
    /** After the order route refused the fast choice: back to standard and ask again. */
    reset: () => {
      setChosen(false)
      setNonce(n => n + 1)
    },
  }
}

/** "Arrives today by 9 pm" / "Arrives tomorrow by 9 pm" / "Arrives Mon, 21 Dec by 9 pm". */
export function usePromiseText() {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const zone = useStoreConfig().region?.timeZone || TIME_ZONE
  return (promiseAt: string, now = Date.now()) => {
    const time = fmt.date(promiseAt, { hour: 'numeric', minute: '2-digit' })
    const days = Math.round((Date.parse(`${storeDay(zone, promiseAt)}T00:00:00Z`) - Date.parse(`${storeDay(zone, now)}T00:00:00Z`)) / 86_400_000)
    if (days === 0) return t('speed.arrivesToday', { time })
    if (days === 1) return t('speed.arrivesTomorrow', { time })
    return t('speed.arrivesOn', { time, date: fmt.date(promiseAt, { weekday: 'short', day: 'numeric', month: 'short' }) })
  }
}

function Countdown({ until }: { until: string }) {
  const t = useTranslations('checkout')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])
  const mins = Math.max(1, Math.ceil((Date.parse(until) - now) / 60_000))
  const h = Math.floor(mins / 60)
  const left = h > 0 ? t('speed.countdownHm', { h, m: mins % 60 }) : t('speed.countdownM', { m: mins })
  return <span className="text-xs text-accent-600 dark:text-accent-400">{t('speed.orderWithin', { time: left })}</span>
}

const money = (fmt: Formatters, n: number) => fmt.money(n, { fractionDigits: Number.isInteger(n) ? 0 : 2 })

/** Standard vs fast delivery choice for the checkout page. */
export function DeliverySpeedPicker({
  quote,
  chosen,
  onChoose,
  standardPrice,
  standardHint,
  disabled,
}: {
  quote: FastQuote
  chosen: boolean
  onChoose: (fast: boolean) => void
  standardPrice: ReactNode
  standardHint?: ReactNode
  disabled?: boolean
}) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const promise = usePromiseText()
  const option = (fast: boolean, title: string, sub: ReactNode, price: ReactNode, extra?: ReactNode) => {
    const on = chosen === fast
    return (
      <label
        className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
          on ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/20' : 'border-border-default hover:border-border-strong'
        } ${disabled ? 'opacity-60 cursor-not-allowed' : ''}`}
      >
        <input
          type="radio"
          name="delivery-speed"
          className="mt-1 accent-accent-500"
          checked={on}
          disabled={disabled}
          onChange={() => onChoose(fast)}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-medium text-foreground">{title}</span>
            <span className="text-sm font-medium text-foreground whitespace-nowrap">{price}</span>
          </span>
          {sub && <span className="block text-sm text-foreground-secondary">{sub}</span>}
          {extra}
        </span>
      </label>
    )
  }
  return (
    <fieldset className="mt-4 space-y-2" aria-label={t('speed.title')}>
      {option(false, t('speed.standard'), standardHint, standardPrice)}
      {option(true, t(quote.speed === 'same_day' ? 'speed.sameDay' : 'speed.nextDay'), promise(quote.promiseAt), money(fmt, quote.charge), <Countdown until={quote.cutoffAt} />)}
    </fieldset>
  )
}

/** One line on an order: "Next-day delivery: promised by Fri, 19 Dec, 9:00 pm". Nothing for standard orders. */
export function DeliveryPromise({ speed, promiseAt, className }: { speed?: string | null; promiseAt?: string | null; className?: string }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  if ((speed !== 'same_day' && speed !== 'next_day') || !promiseAt) return null
  const when = fmt.date(promiseAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  return (
    <p className={className ?? 'text-sm font-medium text-accent-600 dark:text-accent-400'}>
      {t('speed.promised', { speed: t(speed === 'same_day' ? 'speed.sameDay' : 'speed.nextDay'), when })}
    </p>
  )
}

const extraOf = (v: number | string | null | undefined) => Math.max(0, Number(v ?? 0) || 0)

/** Product page: what the picked variant / sub-variant adds to delivery. Nothing for an option without extras. */
export function OptionDeliveryNote({ days, charge, className }: { days?: number | null; charge?: number | string | null; className?: string }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const d = extraOf(days)
  const c = extraOf(charge)
  if (!d && !c) return null
  return (
    <div className={className ?? 'mt-1 space-y-0.5 text-xs text-foreground-secondary'}>
      {d > 0 && <p>{t('optionDelivery.shipsLater', { days: d })}</p>}
      {c > 0 && <p>{t('optionDelivery.extraCharge', { amount: money(fmt, c) })}</p>}
    </div>
  )
}

/** A cart or checkout line: "Ships 12 days later · ₹150 extra delivery". */
export function LineDeliveryNote({ days, charge, className }: { days?: number | null; charge?: number | string | null; className?: string }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const d = extraOf(days)
  const c = extraOf(charge)
  if (!d && !c) return null
  const parts = [d > 0 ? t('optionDelivery.lineShipsLater', { days: d }) : null, c > 0 ? t('optionDelivery.lineCharge', { amount: money(fmt, c) }) : null]
  return <p className={className ?? 'mt-0.5 text-xs text-foreground-secondary'}>{parts.filter(Boolean).join(' · ')}</p>
}

/** Under the delivery charge when it holds options' extra charges. */
export function OptionChargeNote({ amount, className }: { amount?: number | null; className?: string }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const a = extraOf(amount)
  if (!a) return null
  return <p className={className ?? 'text-xs text-foreground-muted'}>{t('optionDelivery.included', { amount: money(fmt, a) })}</p>
}

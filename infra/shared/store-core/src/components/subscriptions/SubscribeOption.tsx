'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatMoney } from '@jeffi/i18n'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'
import PackNote, { usePackPrice } from '@/components/visitor/PackNote'
import { useLocaleRouter } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { subscribeAllowed } from '@/lib/catalog/digital'
import { bp } from '@/lib/shared/business-path'
import { subscriptionSavingsPct } from '@/lib/subscriptions/sellable'
import {
  SUBSCRIPTION_INTERVAL_LABELS,
  SUBSCRIPTION_INTERVALS,
  isSubscriptionInterval,
  type SubscriptionInterval,
} from '@/lib/subscriptions/intervals'

export type PurchaseMode = 'once' | 'subscribe'

interface Quote {
  unitPrice: number
  intervalPrices?: Partial<Record<string, number>>
  oneTimePrice?: number
  totalCycles?: number | null
  minCycles?: number | null
  /** The pack that price and quantity count; null = single pieces. */
  pack?: SoldPack | null
  quantity: number
  /** What can be chosen per cycle. */
  quantities?: number[]
  shipping: number
  amount: number
  intervalLabel: string
}

const UP_TO_TEN = Array.from({ length: 10 }, (_, i) => i + 1)

interface SubscribeOptionProps {
  productId: string
  variantId: string | null
  subVariantId: string | null
  isSubscription: boolean
  intervals: string[] | null | undefined
  digital: boolean
  isBusiness?: boolean
  mode: PurchaseMode
  onModeChange: (mode: PurchaseMode) => void
  /** Message to show instead of subscribing when a variant choice is still missing. */
  needsChoice?: string | null
  disabled?: boolean
}

export function subscribeIntervalsFor(
  masterOn: boolean,
  isSubscription: boolean,
  intervals: string[] | null | undefined
): SubscriptionInterval[] {
  if (!subscribeAllowed(masterOn, isSubscription)) return []
  return (intervals ?? []).filter(isSubscriptionInterval)
}

// Rupees: the AutoPay cap is set in rupees. Store amounts go through the store's formatters.
export const formatInr = (n: number) => formatMoney(Number(n))

/** The interval behind a quote's English `intervalLabel`. */
export const intervalOfLabel = (label: string) => SUBSCRIPTION_INTERVALS.find(i => SUBSCRIPTION_INTERVAL_LABELS[i] === label)

export default function SubscribeOption({
  productId,
  variantId,
  subVariantId,
  isSubscription,
  intervals,
  digital,
  isBusiness = false,
  mode,
  onModeChange,
  needsChoice,
  disabled,
}: SubscribeOptionProps) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const packPrice = usePackPrice()
  const masterOn = useStoreConfig().flags.subscriptionsEnabled
  const { user } = useAuth()
  const router = useLocaleRouter()
  const allowed = subscribeIntervalsFor(masterOn, isSubscription, intervals)
  const [interval, setCycle] = useState<SubscriptionInterval | null>(allowed[0] ?? null)
  const [qty, setQty] = useState(1)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [quoting, setQuoting] = useState(false)
  // Per-interval unit prices for the current item, with the pack they are for; kept across interval switches.
  const [chipPrices, setChipPrices] = useState<Partial<Record<string, number>>>({})
  const [pack, setPack] = useState<SoldPack | null>(null)
  const quantity = digital ? 1 : qty

  useEffect(() => {
    if (mode !== 'subscribe' || !interval || !user || needsChoice) return
    let cancelled = false
    setQuoting(true)
    setQuoteError(null)
    fetch('/api/subscriptions/quote', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(isBusiness ? { 'X-Auth-Portal': 'business' } : {}) },
      body: JSON.stringify({ productId, variantId, subVariantId, interval, quantity }),
    })
      .then(async r => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (cancelled) return
        if (ok) {
          setQuote(data)
          if (data?.intervalPrices) setChipPrices(data.intervalPrices)
          setPack(data?.pack ?? null)
        } else {
          setQuote(null)
          setQuoteError(data?.error || t('subscribeOption.priceFailed'))
        }
      })
      .catch(() => {
        if (!cancelled) setQuoteError(t('subscribeOption.priceFailed'))
      })
      .finally(() => {
        if (!cancelled) setQuoting(false)
      })
    return () => {
      cancelled = true
    }
  }, [mode, interval, quantity, productId, variantId, subVariantId, user, needsChoice, isBusiness, t])

  useEffect(() => {
    setChipPrices({})
    setPack(null)
  }, [productId, variantId, subVariantId])

  if (allowed.length === 0) return null

  const quoted = quote ? intervalOfLabel(quote.intervalLabel) : undefined
  // A pack can have a least quantity: the server answers with what it takes.
  const choices = quote?.quantities ?? UP_TO_TEN
  const chosen = choices.includes(qty) ? qty : (quote?.quantity ?? qty)

  const subscribe = () => {
    if (!interval || needsChoice) return
    const qs = new URLSearchParams({ product: productId, interval, qty: String(digital ? 1 : chosen) })
    if (variantId) qs.set('variant', variantId)
    if (subVariantId) qs.set('subVariant', subVariantId)
    router.push(isBusiness ? bp(`/business/subscribe?${qs}`) : `/subscribe?${qs}`)
  }

  const tab = (m: PurchaseMode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => onModeChange(m)}
      className={`ui-btn relative hit-44 flex-1 px-3 py-2 max-md:min-h-control rounded-md text-sm font-semibold transition-colors ${
        mode === m ? 'bg-primary-600 text-white' : 'text-foreground-secondary hover:bg-surface-secondary'
      }`}
    >
      {label}
    </button>
  )

  return (
    <div className="ui-card rounded-lg border border-border-default bg-surface p-3 space-y-3" data-testid="subscribe-option">
      <div role="tablist" className="flex gap-1 bg-surface-elevated rounded-lg p-1">
        {tab('once', t('subscribeOption.oneTime'))}
        {tab('subscribe', t('subscribeOption.subscribe'))}
      </div>

      {mode === 'subscribe' && (
        <div className="space-y-3">
          <div>
            <p className="text-sm font-medium text-foreground-secondary mb-2">{t('subscribeOption.deliverRenew')}</p>
            <div className="flex flex-wrap gap-x-2 gap-y-3">
              {allowed.map(iv => (
                <button
                  key={iv}
                  type="button"
                  aria-pressed={interval === iv}
                  onClick={() => setCycle(iv)}
                  className={`ui-btn relative hit-44 px-3 py-1.5 max-md:min-h-control rounded-full text-sm border transition-colors ${
                    interval === iv
                      ? 'bg-primary-600 text-white border-primary-600'
                      : 'bg-surface-elevated text-foreground-secondary border-border-secondary hover:border-primary-400'
                  }`}
                >
                  {/* i18n-keys: checkout.subscribeOption.interval.* */}
                  {t(`subscribeOption.interval.${iv}`)}
                  {chipPrices[iv] != null && (
                    <span className="ms-1 opacity-80" data-testid={`interval-price-${iv}`}>
                      · {packPrice(fmt.money(Number(chipPrices[iv]!), { fractionDigits: Number.isInteger(Number(chipPrices[iv]!)) ? 0 : 2 }), pack)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {!digital && (
            <label className="flex items-center gap-2 text-sm text-foreground-secondary">
              {t('subscribeOption.qtyPerCycle')}
              <select
                aria-label={t('subscribeOption.qtyPerCycle')}
                value={chosen}
                onChange={e => setQty(Number(e.target.value))}
                className="ui-input min-h-11 max-md:min-h-control border border-border-secondary rounded-md px-2 py-1 bg-surface-elevated text-foreground lg:min-h-0"
              >
                {choices.map(n => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <PackNote pack={pack} />

          <div className="text-sm" data-testid="subscribe-quote">
            {needsChoice ? (
              <span className="text-foreground-muted">{needsChoice}</span>
            ) : !user ? (
              <span className="text-foreground-muted">{t('subscribeOption.signInHint')}</span>
            ) : quoting && !quote ? (
              <span className="text-foreground-muted">{t('subscribeOption.calculating')}</span>
            ) : quoteError ? (
              <span className="text-red-600 dark:text-red-400">{quoteError}</span>
            ) : quote ? (
              <span className="text-foreground">
                <span className="text-lg font-bold text-primary-600 dark:text-primary-400">
                  {fmt.money(Number(quote.amount))}
                </span>{' '}
                {/* i18n-keys: checkout.subscribeOption.per.* */}
                / {quoted ? t(`subscribeOption.per.${quoted}`) : quote.intervalLabel.toLowerCase()}
                {quote.shipping > 0 && (
                  <span className="text-foreground-muted"> {t('subscribeOption.inclShipping', { amount: fmt.money(Number(quote.shipping)) })}</span>
                )}
                <SavingsNote oneTimePrice={quote.oneTimePrice} unitPrice={quote.unitPrice} />
                <TermNote totalCycles={quote.totalCycles} minCycles={quote.minCycles} digital={digital} />
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={subscribe}
            disabled={disabled || !interval || !!needsChoice || !!quoteError}
            className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-4 max-md:min-h-control max-md:py-1.5 rounded-lg font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
          >
            {t('subscribeOption.subscribe')}
          </button>
          <p className="text-xs text-foreground-muted">{t('subscribeOption.autoRenews')}</p>
        </div>
      )}
    </div>
  )
}

export function SavingsNote({ oneTimePrice, unitPrice }: { oneTimePrice?: number; unitPrice: number }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const pct = subscriptionSavingsPct(Number(oneTimePrice ?? 0), unitPrice)
  if (!pct) return null
  return (
    <span className="block text-xs font-semibold text-green-700 dark:text-green-400" data-testid="subscribe-savings">
      {t('subscribeOption.savings', { pct, amount: fmt.money(Number(oneTimePrice)) })}
    </span>
  )
}

export function TermNote({
  totalCycles,
  minCycles,
  digital,
}: {
  totalCycles?: number | null
  minCycles?: number | null
  digital: boolean
}) {
  const t = useTranslations('checkout')
  const terms = !totalCycles
    ? t('subscribeOption.untilCancel')
    : digital
      ? t('subscribeOption.charges', { count: totalCycles })
      : t('subscribeOption.deliveries', { count: totalCycles })
  return (
    <span className="block text-xs text-foreground-muted" data-testid="subscribe-term">
      {minCycles ? t('subscribeOption.withMinimum', { terms, count: minCycles }) : terms}
    </span>
  )
}

'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import LocaleLink from '@/components/i18n/LocaleLink'
import { useLocaleRouter, useLocalizedHref } from '@/components/i18n/LocaleRouting'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import AddressFormModal from '@/components/visitor/AddressFormModal'
import { bp } from '@/lib/shared/business-path'
import { MAX_CYCLE_AMOUNT_INR } from '@/lib/subscriptions/intervals'
import { SavingsNote, TermNote, formatInr, intervalOfLabel } from './SubscribeOption'
import { SubscribeAddressesSkeleton, SubscribeQuoteSkeleton, SubscribeSkeleton } from '@/components/visitor/skeletons/commerce'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { PaymentSections, otherDisplayConfig, upiFlag, type PaymentChoice } from '@/components/payments'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import Ltr from '@/components/ui/Ltr'
import PackNote, { usePackPrice } from '@/components/visitor/PackNote'
import type { SoldPack } from '@jeffi/api-contracts/src/sold-as'

const CHECKOUT_JS = 'https://checkout.razorpay.com/v1/checkout.js'

interface Address {
  id: string
  full_name: string
  address_line1: string
  address_line2?: string
  city: string
  state: string
  postal_code: string
  phone: string
  is_default: boolean
}

interface Quote {
  productName?: string
  unitPrice: number
  intervalPrices?: Partial<Record<string, number>>
  interval?: string
  oneTimePrice?: number
  totalCycles?: number | null
  minCycles?: number | null
  /** The pack that price and quantity count; null = single pieces. */
  pack?: SoldPack | null
  quantity: number
  shipping: number
  amount: number
  intervalLabel: string
  isDigital: boolean
  collectingAccount: 'platform' | 'own'
  merchantLabel: string
  /** The store's UPI provider is PhonePe: the UPI section sets up a PhonePe Autopay mandate. */
  upiAutopay?: boolean
}

export function SubscribeCheckout({ isBusiness }: { isBusiness: boolean }) {
  const t = useTranslations('checkout')
  const fmt = useStoreFormatters()
  const money = (n: number) => fmt.money(Number(n))
  const packPrice = usePackPrice()
  const localize = useLocalizedHref()
  const { user, isLoading: authLoading } = useAuth()
  const { showToast } = useToast()
  const router = useLocaleRouter()
  const params = useSearchParams()

  const productId = params.get('product') || ''
  const interval = params.get('interval') || ''
  const quantity = Math.min(10, Math.max(1, Math.floor(Number(params.get('qty')) || 1)))
  const variantId = params.get('variant')
  const subVariantId = params.get('subVariant')

  const portalHeader: Record<string, string> = isBusiness ? { 'X-Auth-Portal': 'business' } : {}
  const p = (path: string) => (isBusiness ? bp(`/business${path}`) : path)
  const ordersPath = p('/account/orders')
  const subscriptionsPath = p('/account/subscriptions')

  const [addresses, setAddresses] = useState<Address[]>([])
  const [loadingAddresses, setLoadingAddresses] = useState(true)
  const [selected, setSelected] = useState<Address | null>(null)
  const [showAddressModal, setShowAddressModal] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  // Counts up when the goods changed meanwhile: the page then asks for the price again.
  const [asked, setAsked] = useState(0)
  const [consent, setConsent] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [razorpayLoaded, setRazorpayLoaded] = useState(false)
  const upiEnabled = upiFlag(useStoreConfig().flags)
  // null = default (UPI Autopay when the store's UPI provider is PhonePe).
  const [payPick, setPayPick] = useState<PaymentChoice | null>(null)
  const upiAutopay = upiEnabled && quote?.upiAutopay === true
  const payChoice: PaymentChoice = upiAutopay ? (payPick ?? 'upi') : 'razorpay'
  const authWasLoading = useRef(false)
  const addressesFetched = useRef(false)
  const cycle = quote ? intervalOfLabel(quote.intervalLabel) : undefined
  // i18n-keys: checkout.subscribeOption.interval.*
  // i18n-keys: checkout.subscribe.frequency.*
  const intervalName = cycle ? t(`subscribeOption.interval.${cycle}`) : quote?.intervalLabel
  const frequency = !quote ? t('subscribe.frequency.each') : cycle ? t(`subscribe.frequency.${cycle}`) : quote.intervalLabel.toLowerCase()

  useEffect(() => {
    if (authLoading) authWasLoading.current = true
    const unauth = isBusiness ? !authLoading && !user && authWasLoading.current : !authLoading && !user
    if (unauth) {
      const here = `${window.location.pathname}${window.location.search}`
      router.push(
        isBusiness
          ? bp(`/business/signin?redirect=${encodeURIComponent(here)}`)
          : `/login?redirect=${encodeURIComponent(here)}`
      )
    }
  }, [user, authLoading, isBusiness, router])

  const fetchAddresses = async (preferId?: string) => {
    try {
      const r = await fetch('/api/user/addresses', { credentials: 'include', headers: { ...portalHeader } })
      if (!r.ok) return
      const data = await r.json()
      const list: Address[] = data.addresses || []
      setAddresses(list)
      setSelected(list.find(a => a.id === preferId) || list.find(a => a.is_default) || list[0] || null)
    } catch {
    } finally {
      setLoadingAddresses(false)
    }
  }

  useEffect(() => {
    if (user && !addressesFetched.current) {
      addressesFetched.current = true
      fetchAddresses()
    }
  }, [user])

  useEffect(() => {
    if (!user || !productId || !interval) return
    let cancelled = false
    setQuoteError(null)
    fetch('/api/subscriptions/quote', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...portalHeader },
      body: JSON.stringify({ productId, variantId, subVariantId, interval, quantity, addressId: selected?.id }),
    })
      .then(async r => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (cancelled) return
        if (ok) setQuote(data)
        else {
          setQuote(null)
          setQuoteError(data?.error || t('subscribeOption.priceFailed'))
        }
      })
      .catch(() => !cancelled && setQuoteError(t('subscribeOption.priceFailed')))
    return () => {
      cancelled = true
    }
  }, [user, productId, interval, quantity, variantId, subVariantId, selected?.id, t, asked])

  useEffect(() => {
    if (razorpayLoaded) return
    if (document.querySelector(`script[src="${CHECKOUT_JS}"]`)) {
      setRazorpayLoaded(true)
      return
    }
    const script = document.createElement('script')
    script.src = CHECKOUT_JS
    script.async = true
    script.onload = () => setRazorpayLoaded(true)
    script.onerror = () => setError(t('subscribe.gatewayLoadFailed'))
    document.body.appendChild(script)
  }, [razorpayLoaded, t])

  const verify = async (response: {
    razorpay_payment_id: string
    razorpay_subscription_id: string
    razorpay_signature: string
  }) => {
    try {
      const r = await fetch('/api/subscriptions/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        body: JSON.stringify(response),
      })
      const data = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(data.error || 'Verification failed')
      showToast(t('subscribe.started'), 'success')
      window.location.href = localize(data.orderId ? `${ordersPath}/${data.orderId}` : subscriptionsPath)
    } catch {
      setError(t('subscribe.confirmPending', { id: response.razorpay_payment_id }))
      setSubmitting(false)
    }
  }

  const pay = async () => {
    if (!consent) {
      setError(t('subscribe.agreeFirst'))
      return
    }
    if (!selected) {
      setError(t('subscribe.selectAddress'))
      return
    }
    setError(null)
    setSubmitting(true)
    if (upiAutopay && payChoice === 'upi') {
      try {
        const r = await fetch('/api/subscriptions', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...portalHeader },
          body: JSON.stringify({ productId, variantId, subVariantId, interval, quantity, buyUnit: quote?.pack?.unit, addressId: selected.id, consent: true, method: 'upi_autopay' }),
        })
        const data = await r.json().catch(() => ({}))
        if (r.status === 409) setAsked(n => n + 1)
        if (!r.ok || !data.redirectUrl) throw new Error(data.error || t('subscribe.autopayFailed'))
        // PhonePe's mandate page; it returns to /subscribe/return.
        window.location.href = data.redirectUrl
      } catch (e: any) {
        setError(e?.message || t('subscribe.autopayFailed'))
        setSubmitting(false)
      }
      return
    }
    try {
      const r = await fetch('/api/subscriptions', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', ...portalHeader },
        body: JSON.stringify({
          productId,
          variantId,
          subVariantId,
          interval,
          quantity,
          buyUnit: quote?.pack?.unit,
          addressId: selected.id,
          consent: true,
        }),
      })
      const data = await r.json().catch(() => ({}))
      if (r.status === 409) setAsked(n => n + 1)
      if (!r.ok) throw new Error(data.error || t('subscribe.startFailed'))
      const rzp = new (window as any).Razorpay({
        key: data.keyId,
        subscription_id: data.razorpaySubscriptionId,
        name: data.name,
        description: quote?.productName ? `${quote.productName} · ${intervalName}` : data.description,
        prefill: data.prefill,
        theme: { color: '#f97316' },
        // With PhonePe Autopay in the UPI section, Razorpay offers everything but UPI.
        ...(upiAutopay && { config: otherDisplayConfig() }),
        handler: verify,
        modal: {
          ondismiss: () => {
            setSubmitting(false)
            showToast(t('subscribe.cancelledToast'), 'info')
          },
        },
      })
      rzp.on('payment.failed', (resp: any) => {
        setError(resp?.error?.description || t('subscribe.paymentFailed'))
        setSubmitting(false)
      })
      rzp.open()
    } catch (e: any) {
      setError(e?.message || t('subscribe.startFailed'))
      setSubmitting(false)
    }
  }

  if (authLoading) return <SubscribeSkeleton />
  if (!user) return null

  if (!productId || !interval) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <p className="text-foreground-secondary mb-4">{t('subscribe.nothing')}</p>
        <LocaleLink href={isBusiness ? bp('/business') : '/'} className="inline-flex min-h-11 items-center text-accent-600 font-medium">
          {t('subscribe.continueShopping')}
        </LocaleLink>
      </div>
    )
  }

  const merchant = quote?.merchantLabel || t('upi.theStore')
  const amount = quote ? money(quote.amount) : t('subscribe.amountAbove')
  const canPay = !!quote && !!selected && consent && (razorpayLoaded || (upiAutopay && payChoice === 'upi')) && !submitting

  return (
    <div className="container mx-auto px-4 py-6">
      <h1 className="ui-heading text-2xl font-bold text-foreground mb-4">{t('subscribe.title')}</h1>
      <div className="grid gap-4 lg:grid-cols-3 lg:items-start">
        <section className="ui-card lg:col-span-2 bg-surface-elevated rounded-lg border border-border-default p-4">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="ui-heading font-semibold text-foreground">
              {quote?.isDigital ? t('subscribe.billingAddress') : t('subscribe.deliveryAddress')}
            </h2>
            <button
              type="button"
              onClick={() => setShowAddressModal(true)}
              className="relative hit-44 shrink-0 text-sm text-accent-600 font-medium"
            >
              {t('subscribe.addNew')}
            </button>
          </div>
          {loadingAddresses ? (
            <SubscribeAddressesSkeleton />
          ) : addresses.length === 0 ? (
            <p className="text-sm text-foreground-secondary">{t('subscribe.noAddresses')}</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {addresses.map(a => (
                <label
                  key={a.id}
                  className={`ui-card flex gap-3 p-3 rounded-lg border cursor-pointer ${
                    selected?.id === a.id ? 'border-accent-500 bg-accent-50 dark:bg-accent-900/20' : 'border-border-default'
                  }`}
                >
                  <input
                    type="radio"
                    name="address"
                    checked={selected?.id === a.id}
                    onChange={() => setSelected(a)}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0 break-words text-sm">
                    <span className="font-semibold text-foreground block">{a.full_name}</span>
                    <span className="text-foreground-secondary">
                      <bdi>
                        {a.address_line1}
                        {a.address_line2 ? `, ${a.address_line2}` : ''}, {a.city}, {a.state} <Ltr>{a.postal_code}</Ltr>
                      </bdi>
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </section>

        <section className="ui-card lg:sticky lg:top-4 bg-surface-elevated rounded-lg border border-border-default p-4 space-y-3">
          <h2 className="ui-heading font-semibold text-foreground">{t('subscribe.eachCycle')}</h2>
          {quote?.productName && <p className="text-sm text-foreground-secondary">{quote.productName}</p>}
          {quoteError ? (
            <p className="text-sm text-red-600 dark:text-red-400">{quoteError}</p>
          ) : !quote ? (
            <SubscribeQuoteSkeleton />
          ) : (
            <dl className="text-sm space-y-1" data-testid="subscribe-summary">
              <div className="flex justify-between gap-3">
                <dt className="text-foreground-secondary">{t('subscribe.billed')}</dt>
                <dd data-testid="subscribe-interval-price">
                  {t('subscribe.billedValue', {
                    interval: intervalName ?? '',
                    amount: money(quote.intervalPrices?.[quote.interval ?? interval] ?? quote.unitPrice),
                  })}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-foreground-secondary">
                  {packPrice(money(quote.unitPrice), quote.pack)} × {quote.quantity}
                </dt>
                <dd>{money(quote.unitPrice * quote.quantity)}</dd>
              </div>
              <PackNote pack={quote.pack} />
              {!quote.isDigital && (
                <div className="flex justify-between gap-3">
                  <dt className="text-foreground-secondary">{t('subscribe.shipping')}</dt>
                  <dd>{quote.shipping > 0 ? money(quote.shipping) : selected ? t('subscribe.free') : '—'}</dd>
                </div>
              )}
              <div className="flex justify-between gap-3 font-semibold border-t border-border-default pt-2">
                <dt>{t('subscribe.total')}</dt>
                <dd>{money(quote.amount)}</dd>
              </div>
              <SavingsNote oneTimePrice={quote.oneTimePrice} unitPrice={quote.unitPrice} />
              <TermNote totalCycles={quote.totalCycles} minCycles={quote.minCycles} digital={quote.isDigital} />
            </dl>
          )}

          {upiAutopay && <PaymentSections compact mode="autopay" amountInr={quote?.amount ?? null} upi razorpay value={payChoice} onChange={setPayPick} />}

          <label className="flex gap-2 items-start text-xs text-foreground-secondary">
            <input
              type="checkbox"
              aria-label={t('subscribe.agreeLabel')}
              checked={consent}
              onChange={e => setConsent(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              {quote?.totalCycles
                ? t('subscribe.consentFixed', { amount, frequency, count: quote.totalCycles })
                : t('subscribe.consentOpen', { amount, frequency })}{' '}
              {t('subscribe.firstCharge')}{' '}
              {quote?.minCycles ? t('subscribe.minimumCommitment', { count: quote.minCycles }) : t('subscribe.cancelAnytime')}{' '}
              {t.rich('subscribe.merchantName', { merchant, b: chunks => <strong>{chunks}</strong> })}{' '}
              {t('subscribe.cycleLimit', { max: formatInr(MAX_CYCLE_AMOUNT_INR) })}
            </span>
          </label>

          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

          <button
            type="button"
            onClick={pay}
            disabled={!canPay}
            className="ui-btn w-full bg-accent-500 hover:bg-accent-600 text-white px-6 py-3 max-md:min-h-control rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? t('subscribe.processing') : quote ? t('subscribe.payAndSubscribe', { amount: money(quote.amount) }) : t('subscribeOption.subscribe')}
          </button>
        </section>
      </div>

      <AddressFormModal
        isOpen={showAddressModal}
        onClose={() => setShowAddressModal(false)}
        onSaved={a => {
          setShowAddressModal(false)
          fetchAddresses(a.id)
        }}
        isFirst={!loadingAddresses && addresses.length === 0}
        {...(isBusiness ? { portalHeader: 'business' } : {})}
      />
    </div>
  )
}

export function SubscribeCheckoutVisitor() {
  return (
    <Suspense fallback={<SubscribeSkeleton />}>
      <SubscribeCheckout isBusiness={false} />
    </Suspense>
  )
}

export function SubscribeCheckoutBusiness() {
  return (
    <Suspense fallback={<SubscribeSkeleton />}>
      <SubscribeCheckout isBusiness={true} />
    </Suspense>
  )
}

'use client'

import { useState, useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Sparkles } from 'lucide-react'
import { useToast } from '@/contexts/ToastContext'
import { trackSubscriptionCheckout, type PlanInfo } from '@controller/lib/client/ecom-analytics'
import PageHeader from '../dashboard/_components/PageHeader'
import { Card } from '../dashboard/_components/Card'
import { Zari } from '../_ui/motion'
import { Badge, primaryBtn } from './ui'
import { PaymentSections, cardDisplayConfig, otherDisplayConfig, upiAutopayDisplayConfig, type PaymentChoice } from '@/components/payments'
import { fmtWhole } from '../dashboard/_components/finance'
import { usdText } from '@controller/lib/ecom/usd'
import { AddonBacksNote, FirstPaymentNote, type FirstPayment } from '../_ui/CouponBill'
import type { AddonBack } from '@controller/lib/billing/coupon-preview'

interface Props {
  subscriptionId: string
  checkoutUrl: string | null
  slug: string
  displayName: string
  ownerEmail: string
  ownerName: string | null
  planName: string
  plan: PlanInfo
  razorpayKeyId: string
  /** Offer UPI Autopay as its own section (platform UPI flag). */
  upiAutopay?: boolean
  /** A store outside India pays by card only: what each charge comes to, and rupees to the dollar for the figure beside it. */
  abroad?: { amountInr: number; yearly: boolean; usdRate: number | null } | null
  /** The look of the AI design saved in the wizard: it is built once this is paid. */
  savedLook?: string | null
  /** That design was paid for in Your site (not promised free). */
  savedPaid?: boolean
  /** A plan coupon's months paid at once: what the first payment covers and what follows. */
  firstPayment?: FirstPayment | null
  /** Add-ons charged at their price and given back after charges, with their coupons. */
  addonBacks?: AddonBack[]
}

export default function PaymentTrigger({
  subscriptionId,
  checkoutUrl,
  slug,
  displayName,
  ownerEmail,
  ownerName,
  planName,
  plan,
  razorpayKeyId,
  upiAutopay = false,
  abroad = null,
  savedLook = null,
  savedPaid = false,
  firstPayment = null,
  addonBacks = [],
}: Props) {
  const router = useRouter()
  const t = useTranslations('controller.ecom')
  const locale = useLocale()
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const [scriptLoaded, setScriptLoaded] = useState(false)
  const [method, setMethod] = useState<PaymentChoice>('upi')

  useEffect(() => {
    if ((window as any).Razorpay) {
      setScriptLoaded(true)
      return
    }
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = () => setScriptLoaded(true)
    script.onerror = () => showToast(t('onboard.payment.loadFailed'), 'error')
    document.body.appendChild(script)
    return () => {
      try {
        document.body.removeChild(script)
      } catch {}
    }
  }, [])

  function openCheckout() {
    if (!scriptLoaded) {
      showToast(t('onboard.payment.notReady'), 'error')
      return
    }
    setBusy(true)

    const options = {
      key: razorpayKeyId,
      subscription_id: subscriptionId,
      name: 'Jeffi Commerce',
      description: t('onboard.payment.checkoutDescription', { plan: planName }),
      prefill: {
        email: ownerEmail,
        name: ownerName ?? ownerEmail,
      },
      // Razorpay takes a literal: this is --org-burgundy.
      theme: { color: '#7b1e3a' },
      // UPI section = Razorpay UPI Autopay only; Other = everything but UPI.
      ...(abroad ? { config: cardDisplayConfig() } : upiAutopay && { config: method === 'upi' ? upiAutopayDisplayConfig() : otherDisplayConfig() }),
      callback_url: `${window.location.origin}/onboard/success?tenant=${slug}`,
      modal: {
        ondismiss: () => {
          setBusy(false)
        },
      },
    }

    const rzp = new (window as any).Razorpay(options)
    rzp.on('payment.failed', (response: any) => {
      showToast(response.error?.description || t('onboard.payment.failed'), 'error')
      setBusy(false)
    })
    rzp.open()
    trackSubscriptionCheckout(plan)
  }

  const charge = abroad ? t(abroad.yearly ? 'billing.priceYr' : 'billing.priceMo', { amount: fmtWhole(abroad.amountInr) }) : ''
  const strong = (chunks: ReactNode) => <strong className="text-foreground">{chunks}</strong>
  const bodyValues = {
    name: displayName,
    host: `${slug}.jeffistores.in`,
    b: (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>,
  }

  return (
    <>
      <PageHeader eyebrow={t('onboard.page.eyebrow')} title={t('onboard.payment.title')} actions={<Badge tone="sage">{t('onboard.page.approved')}</Badge>} />
      <Card className="relative">
        <Zari className="absolute inset-x-6 top-0" />
        <p className="text-sm text-foreground-secondary break-words">
          {abroad ? t.rich('onboard.intl.payment.body', bodyValues) : t.rich('onboard.payment.body', bodyValues)}
        </p>
        <FirstPaymentNote payment={firstPayment} className="mt-3 text-foreground-secondary" />
        <AddonBacksNote backs={addonBacks} afterFirst={!!firstPayment} className="mt-1 text-foreground-secondary" />
        {savedLook && (
          <p className="mt-3 flex items-start gap-2 text-sm text-foreground-secondary">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 org-brown" aria-hidden />
            <span className="min-w-0 break-words">{t(savedPaid ? 'onboard.payment.designPaid' : 'onboard.payment.design', { style: savedLook })}</span>
          </p>
        )}
        {abroad && (
          <p className="mt-3 text-sm text-foreground-secondary break-words">
            {abroad.usdRate
              ? t.rich('wallet.breakdownUsd', { total: charge, usd: usdText(abroad.amountInr, abroad.usdRate, locale), strong })
              : t.rich('wallet.breakdownAbroad', { total: charge, strong })}
          </p>
        )}
        {upiAutopay && !abroad && (
          <div className="mt-5 max-w-md">
            <PaymentSections compact mode="autopay" amountInr={plan.monthlyPrice ? Number(plan.monthlyPrice) : null} upi razorpay value={method} onChange={setMethod} />
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
          <button onClick={openCheckout} disabled={busy || !scriptLoaded} className={`${primaryBtn} min-h-11 max-md:min-h-control w-full sm:w-auto px-6`}>
            {busy ? t('onboard.payment.opening') : !scriptLoaded ? t('onboard.payment.loading') : t('onboard.payment.complete')}
          </button>
          <p className="text-xs text-foreground-muted">{t('onboard.payment.secured')}</p>
        </div>
      </Card>
    </>
  )
}

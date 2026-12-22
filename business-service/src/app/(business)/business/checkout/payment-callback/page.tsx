'use client'

import { useEffect, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { Suspense } from 'react'
import { useTranslations } from 'next-intl'
import { Loader2 } from 'lucide-react'

function PaymentCallbackInner() {
  const t = useTranslations('business.checkout')
  const searchParams = useSearchParams()
  const router = useRouter()
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true

    const razorpay_payment_id = searchParams.get('razorpay_payment_id')
    const razorpay_order_id = searchParams.get('razorpay_order_id')
    const razorpay_signature = searchParams.get('razorpay_signature')

    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature) {
      router.replace('/business/checkout')
      return
    }

    try {
      const raw = sessionStorage.getItem('rzp_pending_biz')
      const existing = raw ? JSON.parse(raw) : {}
      sessionStorage.setItem(
        'rzp_pending_biz',
        JSON.stringify({
          ...existing,
          razorpayOrderId: razorpay_order_id,
          razorpayPaymentId: razorpay_payment_id,
          razorpaySignature: razorpay_signature,
          ts: Date.now(),
        })
      )
    } catch {}

    router.replace('/business/checkout')
  }, [])

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center px-4">
      <div className="text-center space-y-3">
        <Loader2 className="w-8 h-8 text-accent-500 animate-spin mx-auto" />
        <p className="text-sm text-foreground-secondary">{t('confirming.title')}</p>
      </div>
    </div>
  )
}

export default function BusinessPaymentCallbackPage() {
  return (
    <Suspense>
      <PaymentCallbackInner />
    </Suspense>
  )
}

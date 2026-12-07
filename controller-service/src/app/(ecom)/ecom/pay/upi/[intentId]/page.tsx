'use client'

import { use } from 'react'
import { UpiCheckoutClient } from '@/components/payments'

export default function UpiCheckoutPage({ params }: { params: Promise<{ intentId: string }> }) {
  const { intentId } = use(params)
  return <UpiCheckoutClient intentId={intentId} fallbackHref="/dashboard/wallet" apiBase="/api/ecom/wallet/topup/upi" />
}

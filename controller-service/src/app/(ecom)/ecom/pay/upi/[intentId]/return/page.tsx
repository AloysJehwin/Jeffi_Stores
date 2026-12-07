'use client'

import { use } from 'react'
import { UpiReturnClient } from '@/components/payments'

export default function UpiReturnPage({ params }: { params: Promise<{ intentId: string }> }) {
  const { intentId } = use(params)
  return <UpiReturnClient intentId={intentId} fallbackHref="/dashboard/wallet" apiBase="/api/ecom/wallet/topup/upi" />
}

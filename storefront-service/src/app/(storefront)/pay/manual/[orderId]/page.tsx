'use client'

import { use } from 'react'
import { ManualPayClient } from '@/components/payments'

export default function ManualPayPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params)
  return (
    <div className="min-h-[70vh] bg-surface px-4 py-10 flex items-center justify-center">
      <ManualPayClient orderId={orderId} orderHref={`/account/orders/${orderId}`} />
    </div>
  )
}

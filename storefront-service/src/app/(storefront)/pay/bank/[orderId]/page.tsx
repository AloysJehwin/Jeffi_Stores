'use client'

import { use } from 'react'
import { BankTransferClient } from '@/components/payments'

export default function BankTransferPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params)
  return (
    <div className="min-h-[70vh] bg-surface px-4 py-10 flex items-center justify-center">
      <BankTransferClient orderId={orderId} orderHref={`/account/orders/${orderId}`} />
    </div>
  )
}

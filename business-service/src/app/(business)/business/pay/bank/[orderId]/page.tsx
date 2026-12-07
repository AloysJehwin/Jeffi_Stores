'use client'

import { use } from 'react'
import { bp } from '@/lib/shared/business-path'
import { BankTransferClient } from '@/components/payments'

const PH = { 'X-Auth-Portal': 'business' }

export default function BankTransferPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params)
  return (
    <div className="min-h-[70vh] bg-surface px-4 py-10 flex items-center justify-center">
      <BankTransferClient orderId={orderId} headers={PH} orderHref={bp(`/business/account/orders/${orderId}`)} />
    </div>
  )
}

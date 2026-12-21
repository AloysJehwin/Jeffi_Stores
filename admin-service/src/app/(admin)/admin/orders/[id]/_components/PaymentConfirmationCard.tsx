'use client'

import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Card, Sk, fetchJson } from '@/components/admin/kit'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import BankProofReview, { type ProofRow } from '@admin/app/(admin)/admin/financial/upi/BankProofReview'
import UpiConfirmationCard from './UpiConfirmationCard'

/** What the customer says they paid straight to the store, by UPI or bank transfer, for staff to confirm. */
export default function PaymentConfirmationCard({
  upi,
  bankOrderId,
  paymentStatus,
}: {
  upi: ComponentProps<typeof UpiConfirmationCard> | null
  bankOrderId: string | null
  paymentStatus: string
}) {
  if (upi) return <UpiConfirmationCard {...upi} />
  return bankOrderId ? <OrderBankProof orderId={bankOrderId} paid={paymentStatus === 'paid'} /> : null
}

function OrderBankProof({ orderId, paid }: { orderId: string; paid: boolean }) {
  const t = useTranslations('admin.commerce')
  const router = useRouter()
  const [data, setData] = useState<{ proof: ProofRow | null; account: string | null } | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback((quiet = false) => {
    // Staff without financial:read are refused: the card stays hidden.
    fetchJson(`/api/admin/payments/bank-transfer?orderId=${encodeURIComponent(orderId)}&limit=1`)
      .then(d => setData({ proof: d.items?.[0] ?? null, account: d.bank?.accountNumber ?? null }))
      .catch(() => !quiet && setData(null))
      .finally(() => setLoading(false))
  }, [orderId])
  useEffect(() => load(), [load])
  useLiveRefresh(() => load(true))

  if (loading && !data) {
    return (
      <Card title={t('orders.bankProof.title')}>
        <Sk className="h-24 w-full rounded-lg" />
      </Card>
    )
  }
  if (!data || (!data.proof && paid)) return null
  return (
    <Card title={t('orders.bankProof.title')}>
      {data.proof ? (
        <BankProofReview
          proof={data.proof}
          account={data.account}
          showOrder={false}
          onDecided={() => {
            load(true)
            router.refresh()
          }}
        />
      ) : (
        <p className="text-sm text-foreground-secondary">{t('orders.bankProof.waiting')}</p>
      )}
    </Card>
  )
}

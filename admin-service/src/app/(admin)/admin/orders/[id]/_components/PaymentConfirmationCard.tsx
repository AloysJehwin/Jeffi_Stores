'use client'

import { useCallback, useEffect, useState, type ComponentProps } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Card, Sk, fetchJson } from '@/components/admin/kit'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import BankProofReview, { type ProofRow } from '@admin/app/(admin)/admin/financial/upi/BankProofReview'
import UpiConfirmationCard from './UpiConfirmationCard'

/** What the customer says they paid straight to the store, by UPI, bank transfer or a manual method, for staff to confirm. */
export default function PaymentConfirmationCard({
  upi,
  bankOrderId,
  paymentStatus,
  orderStatus,
  manual = false,
}: {
  upi: ComponentProps<typeof UpiConfirmationCard> | null
  bankOrderId: string | null
  paymentStatus: string
  orderStatus?: string
  /** Paid with one of the store's manual methods (PayPal, Wise…). */
  manual?: boolean
}) {
  if (upi) return <UpiConfirmationCard {...upi} />
  // A proof can still come only while the order is open and unpaid, as the server takes one.
  const awaiting = ['unpaid', 'pending', 'failed'].includes(paymentStatus) && orderStatus !== 'cancelled'
  return bankOrderId ? <OrderBankProof orderId={bankOrderId} awaiting={awaiting} manual={manual} /> : null
}

function OrderBankProof({ orderId, awaiting, manual }: { orderId: string; awaiting: boolean; manual: boolean }) {
  const t = useTranslations('admin.commerce')
  const router = useRouter()
  const [data, setData] = useState<{ proof: ProofRow | null; account: string | null; decideScope?: string } | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback((quiet = false) => {
    // Staff who may not see payments are refused: the card stays hidden.
    fetchJson(`/api/admin/payments/bank-transfer?orderId=${encodeURIComponent(orderId)}&limit=1`)
      .then(d => setData({ proof: d.items?.[0] ?? null, account: d.bank?.accountNumber ?? null, decideScope: d.decideScope }))
      .catch(() => !quiet && setData(null))
      .finally(() => setLoading(false))
  }, [orderId])
  useEffect(() => load(), [load])
  useLiveRefresh(() => load(true))

  const method = data?.proof?.method?.name
  const title = method ? t('manualPay.cardTitle', { method }) : manual ? t('manualPay.cardTitleAny') : t('orders.bankProof.title')
  if (loading && !data) {
    if (!awaiting) return null
    return (
      <Card title={title}>
        <Sk className="h-24 w-full rounded-lg" />
      </Card>
    )
  }
  if (!data || (!data.proof && !awaiting)) return null
  return (
    <Card title={title}>
      {data.proof ? (
        <BankProofReview
          proof={data.proof}
          account={data.account}
          showOrder={false}
          decideScope={data.decideScope}
          onDecided={() => {
            load(true)
            router.refresh()
          }}
        />
      ) : (
        <p className="text-sm text-foreground-secondary">{manual ? t('manualPay.waiting') : t('orders.bankProof.waiting')}</p>
      )}
    </Card>
  )
}

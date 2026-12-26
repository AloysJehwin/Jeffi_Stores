'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useToast } from '@/contexts/ToastContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Card } from '@/components/admin/kit/layout'
import { FormButton } from '@/components/admin/kit/form'
import Toggle from '@/components/ui/Toggle'
import ExternalRefundForm from './ExternalRefundForm'

interface InitiateRefundButtonProps {
  orderId: string
  orderNumber: string
  amount: number
  isReturn?: boolean
  /** Defaults to the order's full refund; product adjustments pass their own refund route. */
  endpoint?: string
  heading?: string
  description?: string
  /** A completed Razorpay payment (abroad: Stripe or PayPal) can take the refund; otherwise it can only be recorded. */
  gateway?: boolean
  /** Order refunds: the admin sets the amount recorded. Every refund can email the customer (a change's refund also when
   *  it goes through the gateway; an order's always mails then). */
  orderRefund?: boolean
  /** After a withdrawal from the whole order: the delivery costs in the amount, said beside it. */
  delivery?: number
}

export default function InitiateRefundButton({ orderId, orderNumber, amount, isReturn, endpoint, heading, description, gateway = true, orderRefund = !endpoint, delivery }: InitiateRefundButtonProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const money = (n: number) => f.number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  // India keeps its ₹ figures; abroad the store's currency.
  const amountText = (n: number) => (india ? `₹${money(n)}` : f.money(n))
  const bold = (chunks: React.ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>
  const [mode, setMode] = useState<'idle' | 'confirm' | 'external'>('idle')
  const [isProcessing, setIsProcessing] = useState(false)
  const [notify, setNotify] = useState(true)
  const { showToast } = useToast()
  const router = useRouter()
  const url = endpoint ?? `/api/orders/${orderId}/refund`

  async function handleRefund() {
    setIsProcessing(true)
    try {
      const response = await fetch(url, {
        method: 'POST',
        ...(orderRefund ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ notify }) }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.code === 'refund_busy' ? t('orders.refund.busy') : data.code === 'already_refunded' ? t('orders.refund.alreadyRefunded') : data.error || t('orders.refund.failed'))
      }
      // The gateway held less than was owed, or refused a later payment: what went back stands, the rest is still owed.
      if (Number(data.stillOwed) > 0) showToast(t('orders.refund.partSent', { sent: amountText(Number(data.totalRefunded) || 0), owed: amountText(Number(data.stillOwed)) }), 'warning')
      else showToast(t('orders.refund.initiated', { amount: india ? `₹${f.number(amount)}` : f.money(amount), order: orderNumber }), 'success')
      router.refresh()
    } catch (err: any) {
      showToast(err.message || t('orders.refund.failedRetry'), 'error')
    } finally {
      setIsProcessing(false)
      setMode('idle')
    }
  }

  return (
    <Card title={<span className="text-blue-600 dark:text-blue-400">{heading ?? t('orders.refund.pending')}</span>}>
      <p className="text-sm text-foreground-secondary mb-4">
        {description ? (
          <>
            {description} <span className="font-semibold text-foreground">{amountText(amount)}</span>.
          </>
        ) : (
          <>
            {t.rich(isReturn ? 'orders.refund.owedReturned' : 'orders.refund.owedCancelled', { amount: amountText(amount), b: bold })}{' '}
            {!!delivery && delivery > 0 && <>{t('orders.returnReview.wholeWithdrawal', { delivery: amountText(delivery) })} </>}
            {gateway ? t('orders.refund.gatewayNote') : india ? t('orders.refund.manualNote') : t('orders.refund.abroad.manualNote')}
          </>
        )}
      </p>

      <RequireWrite scope="orders:write">
        {mode === 'external' ? (
          <ExternalRefundForm
            endpoint={url}
            amount={amount}
            razorpayPaid={india && gateway}
            amountEditable={orderRefund}
            notifyOption
            onCancel={() => setMode('idle')}
          />
        ) : mode === 'confirm' ? (
          <div className="flex flex-wrap items-center gap-2">
            {!orderRefund && (
              <div className="basis-full">
                <Toggle size="sm" checked={notify} onChange={setNotify} label={t('orders.externalRefund.notify')} />
              </div>
            )}
            <FormButton type="button" onClick={handleRefund} pending={isProcessing} pendingLabel={t('orders.refund.processing')}>
              {t('orders.refund.confirm')}
            </FormButton>
            <FormButton type="button" variant="secondary" onClick={() => setMode('idle')} disabled={isProcessing}>
              {tc('actions.cancel')}
            </FormButton>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {gateway ? (
              <FormButton type="button" onClick={() => setMode('confirm')}>
                {t('orders.refund.initiate', { amount: amountText(amount) })}
              </FormButton>
            ) : null}
            <FormButton type="button" variant={gateway ? 'secondary' : 'primary'} onClick={() => setMode('external')}>
              {gateway ? t('orders.refund.anotherWay') : t('orders.refund.markRefunded', { amount: amountText(amount) })}
            </FormButton>
          </div>
        )}
      </RequireWrite>
    </Card>
  )
}

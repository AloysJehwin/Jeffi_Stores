'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { useToast } from '@/contexts/ToastContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Card } from '@/components/admin/kit/layout'
import { FormButton } from '@/components/admin/kit/form'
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
  /** A completed Razorpay payment can take the refund; otherwise it can only be recorded. */
  gateway?: boolean
  /** Order refunds: the admin sets the amount recorded and can email the customer. */
  orderRefund?: boolean
}

export default function InitiateRefundButton({ orderId, orderNumber, amount, isReturn, endpoint, heading, description, gateway = true, orderRefund = !endpoint }: InitiateRefundButtonProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = createFormatters(useLocale())
  const money = (n: number) => f.number(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const bold = (chunks: React.ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>
  const [mode, setMode] = useState<'idle' | 'confirm' | 'external'>('idle')
  const [isProcessing, setIsProcessing] = useState(false)
  const { showToast } = useToast()
  const router = useRouter()
  const url = endpoint ?? `/api/orders/${orderId}/refund`

  async function handleRefund() {
    setIsProcessing(true)
    try {
      const response = await fetch(url, {
        method: 'POST',
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || t('orders.refund.failed'))
      }
      showToast(t('orders.refund.initiated', { amount: `₹${f.number(amount)}`, order: orderNumber }), 'success')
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
            {description} <span className="font-semibold text-foreground">₹{money(amount)}</span>.
          </>
        ) : (
          <>
            {t.rich(isReturn ? 'orders.refund.owedReturned' : 'orders.refund.owedCancelled', { amount: `₹${money(amount)}`, b: bold })}{' '}
            {gateway ? t('orders.refund.gatewayNote') : t('orders.refund.manualNote')}
          </>
        )}
      </p>

      <RequireWrite scope="orders:write">
        {mode === 'external' ? (
          <ExternalRefundForm
            endpoint={url}
            amount={amount}
            razorpayPaid={gateway}
            amountEditable={orderRefund}
            notifyOption={orderRefund}
            onCancel={() => setMode('idle')}
          />
        ) : mode === 'confirm' ? (
          <div className="flex flex-wrap items-center gap-2">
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
                {t('orders.refund.initiate', { amount: `₹${money(amount)}` })}
              </FormButton>
            ) : null}
            <FormButton type="button" variant={gateway ? 'secondary' : 'primary'} onClick={() => setMode('external')}>
              {gateway ? t('orders.refund.anotherWay') : t('orders.refund.markRefunded', { amount: `₹${money(amount)}` })}
            </FormButton>
          </div>
        )}
      </RequireWrite>
    </Card>
  )
}

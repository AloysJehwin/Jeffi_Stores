'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { RotateCcw } from 'lucide-react'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

export default function RetryRefundButton({ orderId, refundId, amount }: { orderId: string; refundId: string; amount: number }) {
  const t = useTranslations('admin.commerce')
  const toast = useActionToast()
  const router = useRouter()
  const confirm = useConfirm()
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const [busy, setBusy] = useState(false)

  async function retry() {
    const ok = await confirm({
      title: t('orders.retryRefund.confirmTitle'),
      message: t('orders.retryRefund.confirmMessage', { amount: india ? amount.toFixed(2) : f.money(amount) }),
      confirmLabel: t('orders.retryRefund.retry'),
    })
    if (!ok) return
    setBusy(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/refunds/${refundId}/retry`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('orders.retryRefund.failed'))
      toast.success(t('orders.retryRefund.sent'))
      router.refresh()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <RequireWrite scope="orders:write">
      <button
        onClick={retry}
        disabled={busy}
        className="control-sm border border-red-500/40 text-red-600 hover:bg-red-500/10 disabled:opacity-60 dark:text-red-400"
      >
        <RotateCcw className="h-3.5 w-3.5" />
        {busy ? t('orders.retryRefund.retrying') : t('orders.retryRefund.retry')}
      </button>
    </RequireWrite>
  )
}

'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Loader2, Mail } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { Badge } from '@/components/admin/kit/core'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { usePhoneConfirm } from '@/components/admin/kit/dialog'

export default function RetryPaymentEmailButton({ orderId }: { orderId: string }) {
  const t = useTranslations('admin.commerce')
  const toast = useActionToast()
  const [state, setState] = useState<'idle' | 'loading' | 'sent' | 'error'>('idle')

  async function handleClick() {
    setState('loading')
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/retry-email`, { method: 'POST' })
      setState(res.ok ? 'sent' : 'error')
      if (res.ok) toast.success(t('orders.retryEmail.sent'))
      else toast.error(t('orders.retryEmail.failed'))
    } catch {
      setState('error')
      toast.error(t('orders.retryEmail.failed'))
    }
  }

  const confirm = usePhoneConfirm({
    title: t('orders.retryEmail.confirmTitle'),
    message: t('orders.retryEmail.confirmMessage'),
    confirmLabel: t('orders.retryEmail.sendEmail'),
    run: handleClick,
  })

  if (state === 'sent') {
    return (
      <Badge tone="green">{t('orders.retryEmail.badge')}</Badge>
    )
  }

  const label = state === 'loading' ? t('orders.retryEmail.sending') : state === 'error' ? t('orders.retryEmail.retry') : t('orders.retryEmail.send')

  return (
    <RequireWrite scope="orders:write">
      <button
        onClick={confirm.trigger}
        disabled={state === 'loading'}
        aria-label={label}
        title={label}
        className={`control-md border border-red-500/40 text-red-600 hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-60 dark:text-red-400 ${phoneIcon}`}
      >
        {state === 'loading' ? <Loader2 className="h-4 w-4 animate-spin max-md:h-5 max-md:w-5" /> : <Mail className="h-4 w-4 max-md:h-5 max-md:w-5" />}
        {label}
      </button>
      {confirm.dialog}
    </RequireWrite>
  )
}

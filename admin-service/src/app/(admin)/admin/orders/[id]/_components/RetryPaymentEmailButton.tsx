'use client'

import { useState } from 'react'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { Loader2, Mail } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { Badge } from '@/components/admin/kit/core'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { usePhoneConfirm } from '@/components/admin/kit/dialog'

export default function RetryPaymentEmailButton({ orderId }: { orderId: string }) {
  const toast = useActionToast()
  const [state, setState] = useState<'idle' | 'loading' | 'sent' | 'error'>('idle')

  async function handleClick() {
    setState('loading')
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/retry-email`, { method: 'POST' })
      setState(res.ok ? 'sent' : 'error')
      if (res.ok) toast.success('Re-order email sent.')
      else toast.error('Could not send the re-order email.')
    } catch {
      setState('error')
      toast.error('Could not send the re-order email.')
    }
  }

  const confirm = usePhoneConfirm({ title: 'Send re-order email?', message: 'This emails the customer now.', confirmLabel: 'Send email', run: handleClick })

  if (state === 'sent') {
    return (
      <Badge tone="green">Email sent</Badge>
    )
  }

  const label = state === 'loading' ? 'Sending…' : state === 'error' ? 'Retry failed — try again' : 'Send re-order email'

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

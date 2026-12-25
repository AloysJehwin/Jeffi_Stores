'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { usePrompt } from '@/contexts/ConfirmContext'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

// Erases the account on the customer's emailed request (/legal/account-deletion). Same as self-service.
export default function EraseCustomerButton({
  customerId,
  customerName,
}: {
  customerId: string
  customerName: string
}) {
  const t = useTranslations('admin.customers')
  const { showToast } = useToast()
  const prompt = usePrompt()
  const router = useRouter()
  const india = useStoreIsIndia()
  const [busy, setBusy] = useState(false)

  async function erase() {
    setBusy(true)
    try {
      const check = await fetch(`/api/admin/customers/${customerId}/erase`).then(r => r.json())
      if (check.blockers?.length) {
        showToast(check.blockers.map((b: { message: string }) => b.message).join(' '), 'error')
        return
      }
      const typed = await prompt({
        title: t('customers.erase.title', { name: customerName }),
        message: t(india ? 'customers.erase.message' : 'customers.erase.abroad.message', { n: String(check.retainedOrders || 0), word: 'DELETE' }),
        placeholder: 'DELETE',
        confirmLabel: t('customers.erase.confirm'),
      })
      if (typed !== 'DELETE') return
      const res = await fetch(`/api/admin/customers/${customerId}/erase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE', reason: 'Customer request' }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast(data.error || t('customers.erase.failed'), 'error')
        return
      }
      showToast(t('customers.erase.done'), 'success')
      router.refresh()
    } catch {
      showToast(t('customers.erase.network'), 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <RequireWrite scope="customers:write">
      <button
        onClick={erase}
        disabled={busy}
        className="mt-3 px-4 h-control whitespace-nowrap rounded-lg border border-red-500/40 text-sm font-medium text-red-600 transition-colors hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
      >
        {busy ? t('customers.erase.checking') : t('customers.erase.button')}
      </button>
    </RequireWrite>
  )
}

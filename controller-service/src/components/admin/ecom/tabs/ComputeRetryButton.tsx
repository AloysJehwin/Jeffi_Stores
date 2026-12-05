'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { RotateCcw } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'
import { useCanWrite } from '@/contexts/AdminScopesContext'

// Restarts a failed compute change from the step it stopped at.
export default function ComputeRetryButton({ tenantId }: { tenantId: string }) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const toast = useActionToast()
  const canWrite = useCanWrite('ecom_customers')

  const retry = async () => {
    const res = await fetch(`/api/admin/ecom/${tenantId}/compute`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'retry' }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    toast.result(res?.ok ? { ok: true, text: t('tenantTabs.infrastructure.retrying') } : { ok: false, text: data?.error || t('tenantTabs.infrastructure.retryFailed') })
    if (res?.ok) router.refresh()
  }

  if (!canWrite) return null
  return <ActionButton action={{ label: t('tenantTabs.infrastructure.retry'), icon: RotateCcw, onClick: retry }} />
}

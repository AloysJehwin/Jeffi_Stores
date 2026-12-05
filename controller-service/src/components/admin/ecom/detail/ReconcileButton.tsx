'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { RefreshCw } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'

/** Settles captured transactions whose Route transfer already went through at Razorpay. */
export default function ReconcileButton({ tenantId }: { tenantId: string }) {
  const router = useRouter()
  const toast = useActionToast()
  const t = useTranslations('controller.console')

  async function run() {
    const res = await fetch(`/api/admin/ecom/${tenantId}/reconcile-settlements`, { method: 'POST' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.reconcile.failed'))
    toast.success(t('tenantDetail.reconcile.settled', { settled: String(data.settled), scanned: String(data.scanned) }))
    router.refresh()
  }

  return <ActionButton action={{ label: t('tenantDetail.reconcile.action'), icon: RefreshCw, onClick: run }} />
}

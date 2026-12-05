'use client'

import { useTranslations } from 'next-intl'
import { RefreshCw } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'

/** Re-applies the store's DNS host set to its current plan (adds hosts the plan now includes, removes ones it doesn't). */
export default function DnsResyncButton({ tenantId, disabled }: { tenantId: string; disabled?: boolean }) {
  const toast = useActionToast()
  const t = useTranslations('controller.console')

  async function resync() {
    const res = await fetch(`/api/admin/ecom/${tenantId}/dns/resync`, { method: 'POST' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantDetail.dns.failed'))
    const added: string[] = data.added ?? []
    const removed: string[] = data.removed ?? []
    toast.success(added.length === 0 && removed.length === 0 ? t('tenantDetail.dns.inSync') : t('tenantDetail.dns.changed', { added: added.length, removed: removed.length }))
  }

  return <ActionButton action={{ label: t('tenantDetail.dns.resync'), icon: RefreshCw, onClick: resync, disabled }} />
}

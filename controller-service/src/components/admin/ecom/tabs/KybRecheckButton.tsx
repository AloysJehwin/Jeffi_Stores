'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { LoaderCircle, RefreshCw } from 'lucide-react'
import { ActionButton, useActionToast } from '@/components/admin/kit'

/**
 * Runs the automatic check again on every document on file except approved ones. While any is being checked, the tab
 * refreshes every few seconds, for two minutes at most.
 */
export default function KybRecheckButton({ tenantId, checking }: { tenantId: string; checking: number }) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const toast = useActionToast()
  const [polls, setPolls] = useState(0)

  useEffect(() => {
    if (!checking || polls >= 24) return
    const timer = setTimeout(() => {
      setPolls(n => n + 1)
      router.refresh()
    }, 5000)
    return () => clearTimeout(timer)
  }, [checking, polls, router])

  async function recheck() {
    const res = await fetch(`/api/admin/ecom/kyc/${tenantId}/kyb/recheck`, { method: 'POST' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (!res?.ok) return toast.error(data?.error || t('tenantTabs.shared.failed'))
    if (!data?.count) return toast.info(t('tenantTabs.kyc.recheck.nothing'))
    toast.success(t('tenantTabs.kyc.recheck.started', { count: data.count }))
    setPolls(0)
    router.refresh()
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {checking > 0 && (
        <span className="inline-flex items-center gap-1.5 text-xs text-foreground-muted">
          <LoaderCircle aria-hidden className="h-3.5 w-3.5 animate-spin" />
          {t('tenantTabs.kyc.recheck.checking', { count: checking })}
        </span>
      )}
      <ActionButton action={{ label: t('tenantTabs.kyc.recheck.run'), icon: RefreshCw, onClick: recheck }} />
    </div>
  )
}

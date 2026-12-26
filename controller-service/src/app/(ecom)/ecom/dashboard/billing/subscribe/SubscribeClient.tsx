'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'

export default function SubscribeClient({ tenantSlug }: { tenantSlug: string }) {
  const t = useTranslations('controller.ecom')
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)

  async function start() {
    setBusy(true)
    try {
      const res = await fetch(`/api/ecom/billing/subscribe?tenant=${encodeURIComponent(tenantSlug)}`, { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.checkoutUrl) {
        showToast(data.error || t('billing.subscribe.failed'), 'error')
        setBusy(false)
        return
      }
      showToast(t('billing.subscribe.opening'), 'info')
      window.location.href = data.checkoutUrl
    } catch {
      showToast(t('billing.toast.network'), 'error')
      setBusy(false)
    }
  }

  return (
    <button
      onClick={start}
      disabled={busy}
      className="ecom-accent-bg ecom-sheen ecom-focus max-w-full rounded-full px-6 py-3 max-md:min-h-control max-md:py-1.5 text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {busy ? t('billing.subscribe.openingShort') : t('billing.subscribe.continue')}
    </button>
  )
}

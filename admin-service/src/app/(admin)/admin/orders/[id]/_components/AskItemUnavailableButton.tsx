'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { Check, Loader2, PackageX } from 'lucide-react'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useActionToast } from '@/components/admin/kit/toast'

/** Ask the customer, by email and WhatsApp, what to do about one unavailable item; their reply (refund, alternative, wait) comes back to the order. */
export default function AskItemUnavailableButton({ orderId, itemId, itemName, askedAt = null }: { orderId: string; itemId: string; itemName: string; askedAt?: string | null }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const router = useRouter()
  const confirm = useConfirm()
  const toast = useActionToast()
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const asked = !!askedAt

  async function ask() {
    const ok = await confirm({
      title: asked ? t('orders.unavailable.askAgainTitle') : t('orders.unavailable.itemTitle'),
      message: asked ? t('orders.unavailable.askMessageAgain', { item: itemName }) : t('orders.unavailable.askMessage', { item: itemName }),
      confirmLabel: t('orders.unavailable.send'),
    })
    if (!ok) return
    setState('sending')
    const res = await fetch(`/api/admin/orders/${orderId}/items/${itemId}/ask-unavailable`, { method: 'POST' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    if (res?.ok) {
      setState('sent')
      const channels: Record<string, string> = { email: t('orders.unavailable.channelEmail'), whatsapp: 'WhatsApp' }
      const by = f.list((data?.channels as string[] | undefined)?.map(c => channels[c] ?? c) ?? [])
      toast.success(by ? t('orders.unavailable.askedBy', { channels: by }) : t('orders.unavailable.asked'))
      // Reloads the server data, so "Asked …" shows and survives a reload.
      router.refresh()
    } else {
      setState('idle')
      toast.error(data?.error || t('orders.unavailable.failed'))
    }
  }

  const label = state === 'sent' ? t('orders.unavailable.customerAsked') : asked ? t('orders.unavailable.askAgain') : t('orders.unavailable.askLabel')
  const icon = state === 'sending' ? <Loader2 className="h-4 w-4 animate-spin" /> : state === 'sent' ? <Check className="h-4 w-4 text-green-600" /> : <PackageX className="h-4 w-4" />
  return (
    <RequireWrite scope="orders:write">
      <button
        type="button"
        onClick={ask}
        disabled={state !== 'idle'}
        className="relative hit-44 inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md border border-border-default px-2.5 py-1 max-md:min-h-control text-start text-xs font-semibold text-foreground hover:bg-surface-secondary disabled:pointer-events-none disabled:opacity-70 [&>svg]:shrink-0"
      >
        {icon}
        {label}
      </button>
    </RequireWrite>
  )
}

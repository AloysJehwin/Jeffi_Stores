'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'

interface Props {
  orderId: string
  remittedAt: string | null
  codAmount: number
}

/**
 * COD remittance tracker — shown on delivered COD orders whose cash Delhivery
 * has collected but not yet remitted to the seller. Marks/clears cod_remitted_at
 * via PATCH /api/admin/orders/[id].
 */
export default function CodRemittanceButton({ orderId, remittedAt, codAmount }: Props) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const toast = useActionToast()
  const [saving, setSaving] = useState(false)
  const [refreshing, startTransition] = useTransition()
  const busy = saving || refreshing
  const router = useRouter()
  const canWrite = useCanWrite('financial:write')

  async function setRemitted(remitted: boolean) {
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cod_remitted: remitted }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error || t('orders.cod.failed'))
      }
      startTransition(() => {
        setSaving(false)
        router.refresh()
      })
    } catch (e: any) {
      toast.error(e.message)
      setSaving(false)
    }
  }

  // India keeps its rupee figure; abroad the store's currency.
  const inr = india ? `₹${codAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : f.money(codAmount)

  if (remittedAt) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-green-500/40 bg-green-500/5 px-4 py-3">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-green-600" />
          <p className="text-sm text-foreground">
            {t('orders.cod.remittedOn', { amount: inr, date: f.date(remittedAt, { day: 'numeric', month: 'short', year: 'numeric' }) })}
          </p>
        </div>
        {canWrite && (
          <button
            onClick={() => setRemitted(false)}
            disabled={busy}
            className="text-xs text-foreground-muted hover:text-foreground disabled:opacity-50 transition-colors"
          >
            {busy ? '…' : t('orders.cod.undo')}
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3">
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 flex-shrink-0 text-amber-600" />
        <p className="text-sm font-medium text-foreground">{t('orders.cod.notRemitted', { amount: inr })}</p>
      </div>
      {canWrite && (
        <button
          onClick={() => setRemitted(true)}
          disabled={busy}
          className="control-sm flex-shrink-0 bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
        >
          {busy ? t('orders.cod.saving') : t('orders.cod.markRemitted')}
        </button>
      )}
    </div>
  )
}

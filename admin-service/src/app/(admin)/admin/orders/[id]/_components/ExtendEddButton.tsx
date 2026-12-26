'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import DatePicker from '@/components/ui/DatePicker'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'

export default function ExtendEddButton({ orderId, currentEdd }: { orderId: string; currentEdd: string | null }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(currentEdd ?? '')
  // A refresh brings the saved date; the picker follows it unless it is open.
  const [seenEdd, setSeenEdd] = useState(currentEdd)
  if (seenEdd !== currentEdd) {
    setSeenEdd(currentEdd)
    if (!open) setDate(currentEdd ?? '')
  }
  const toast = useActionToast()
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [refreshing, startTransition] = useTransition()

  async function save() {
    if (!date) return
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estimated_delivery_date: date }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error || t('orders.eddForm.failed'))
      }
      // Closes with the redrawn page, in place.
      startTransition(() => {
        setOpen(false)
        setSaving(false)
        router.refresh()
      })
    } catch (e: any) {
      toast.error(e.message)
      setSaving(false)
    }
  }

  if (!open) {
    return (
      <RequireWrite scope="orders:write">
        <button onClick={() => setOpen(true)} className="mt-2 text-xs text-accent-500 hover:underline max-md:relative max-md:hit-44">
          {currentEdd ? t('orders.eddForm.change') : t('orders.eddForm.set')}
        </button>
      </RequireWrite>
    )
  }

  return (
    <RequireWrite scope="orders:write">
      <div className="mt-3 flex flex-col gap-2">
        <DatePicker value={date} onChange={setDate} className="w-full" />
        <div className="flex gap-2">
          <button
            onClick={save}
            disabled={!date || saving || refreshing}
            className="control-sm bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
          >
            {saving || refreshing ? t('orders.eddForm.saving') : tc('actions.save')}
          </button>
          <button
            onClick={() => setOpen(false)}
            className="control-sm border border-border-default font-semibold text-foreground hover:bg-surface-secondary"
          >
            {tc('actions.cancel')}
          </button>
        </div>
      </div>
    </RequireWrite>
  )
}

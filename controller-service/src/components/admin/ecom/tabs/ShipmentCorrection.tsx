'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Sheet, useActionToast } from '@/components/admin/kit'
import type { ShipmentRow } from '@controller/lib/orders/tenant-shipments-shared'

const field = 'field-md w-full border border-border-default bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40'

/** Sets (first time) or corrects a shipment's real Delhivery charge; the wallet is netted to it. */
export default function ShipmentCorrection({ tenantId, shipment, onClose }: { tenantId: string; shipment: ShipmentRow | null; onClose: () => void }) {
  return shipment ? <Form key={shipment.id} tenantId={tenantId} s={shipment} onClose={onClose} /> : null
}

function Form({ tenantId, s, onClose }: { tenantId: string; s: ShipmentRow; onClose: () => void }) {
  const t = useTranslations('controller.console')
  const router = useRouter()
  const toast = useActionToast()
  const [amount, setAmount] = useState(s.delhivery_billed_amount != null ? String(Number(s.delhivery_billed_amount)) : '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const billed = s.delhivery_billed_at != null

  async function submit(e?: React.FormEvent) {
    e?.preventDefault()
    const value = Number(amount)
    if (amount.trim() === '' || !(value >= 0)) return setErr(t('tenantTabs.shipments.invalidAmount'))
    if (!note.trim()) return setErr(t('tenantTabs.shipments.noteRequired'))
    setBusy(true)
    setErr(null)
    const res = await fetch(`/api/admin/ecom/${tenantId}/shipments/${s.id}/correct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chargedAmount: value, proofNote: note.trim() }),
    }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(false)
    if (!res?.ok) return setErr(data?.error || t('tenantTabs.shipments.correctionFailed'))
    toast.success(billed ? t('tenantTabs.shipments.chargeCorrected') : t('tenantTabs.shipments.chargeSet'))
    onClose()
    router.refresh()
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={billed ? t('tenantTabs.shipments.correctTitle') : t('tenantTabs.shipments.setTitle')}
      description={t('tenantTabs.shipments.description', { order: s.order_number || '—', awb: s.awb_number || '—' })}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className="control-md text-foreground-secondary hover:text-foreground">
            {t('tenantTabs.shared.cancel')}
          </button>
          <button type="submit" form={`ship-${s.id}`} disabled={busy} className="control-md bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50">
            {busy ? t('tenantTabs.shipments.saving') : t('tenantTabs.shipments.apply')}
          </button>
        </>
      }
    >
      <form id={`ship-${s.id}`} onSubmit={submit} className="space-y-3">
        <p className="text-xs text-foreground-muted">
          {billed ? t('tenantTabs.shipments.correctNote') : t('tenantTabs.shipments.setNote')}
        </p>
        <label className="block space-y-1">
          <span className="block text-xs text-foreground-muted">{t('tenantTabs.shipments.actualBilled')}</span>
          <input className={field} inputMode="decimal" autoFocus value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
        </label>
        <label className="block space-y-1">
          <span className="block text-xs text-foreground-muted">{t('tenantTabs.shipments.proof')}</span>
          <input className={field} placeholder={t('tenantTabs.shipments.proofPlaceholder')} value={note} onChange={e => setNote(e.target.value)} />
        </label>
        {err && <p className="break-words text-xs text-red-600 dark:text-red-400">{err}</p>}
      </form>
    </Sheet>
  )
}

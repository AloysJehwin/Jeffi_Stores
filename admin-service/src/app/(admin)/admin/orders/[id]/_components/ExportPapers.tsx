'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { isPortCode, type ExportType } from '@jeffi/gst'
import DatePicker from '@/components/ui/DatePicker'
import { Card, FormButton, FormField, TextInput } from '@/components/admin/kit'
import { useActionToast } from '@/components/admin/kit/toast'

export interface ShippingBill {
  no: string
  /** YYYY-MM-DD */
  date: string
  port: string
}

/** How a sale abroad is taxed, and its shipping bill once customs has written one: GSTR-1 names it in table 6A. */
export default function ExportPapers({ orderId, type, lutNo, saved, canWrite }: {
  orderId: string
  type: ExportType
  lutNo: string | null
  saved: ShippingBill
  canWrite: boolean
}) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const toast = useActionToast()
  const router = useRouter()
  const [bill, setBill] = useState(saved)
  const [saving, setSaving] = useState(false)
  const [refreshing, startTransition] = useTransition()
  const set = (part: Partial<ShippingBill>) => setBill(b => ({ ...b, ...part }))
  const badPort = bill.port !== '' && !isPortCode(bill.port)
  const changed = bill.no.trim() !== saved.no || bill.date !== saved.date || bill.port !== saved.port

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (badPort || !changed) return
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ export_shipping_bill_no: bill.no.trim(), export_shipping_bill_date: bill.date, export_port_code: bill.port }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error)
      toast.success(t('orders.export.saved'))
      startTransition(() => router.refresh())
    } catch (err) {
      toast.error((err as Error).message || t('orders.tracking.failed'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title={t('orders.export.title')}>
      <p className="mb-3 break-words text-sm text-foreground-secondary">
        {t(type === 'lut' ? 'gst.exports.withoutTax' : 'gst.exports.withTax')}
        {lutNo && ` · ${lutNo}`}
      </p>
      <form onSubmit={save} className="space-y-3">
        <FormField label={t('orders.export.billNo')} htmlFor="export-bill-no" hint={t('orders.export.billHint')}>
          <TextInput id="export-bill-no" value={bill.no} onChange={e => set({ no: e.target.value })} maxLength={20} autoComplete="off" disabled={!canWrite} />
        </FormField>
        <FormField label={t('orders.export.billDate')}>
          <DatePicker value={bill.date} onChange={date => set({ date })} clearable disabled={!canWrite} className="w-full" aria-label={t('orders.export.billDate')} />
        </FormField>
        <FormField
          label={t('orders.export.portCode')}
          htmlFor="export-port"
          hint={badPort ? undefined : t('orders.export.portHint')}
          error={badPort ? t('orders.export.badPort') : undefined}
        >
          <TextInput id="export-port" value={bill.port} onChange={e => set({ port: e.target.value.trim().toUpperCase() })} maxLength={6} autoComplete="off" disabled={!canWrite} />
        </FormField>
        {canWrite && (
          <FormButton disabled={!changed || badPort} pending={saving || refreshing} pendingLabel={t('orders.tracking.saving')}>
            {tc('actions.save')}
          </FormButton>
        )}
      </form>
    </Card>
  )
}

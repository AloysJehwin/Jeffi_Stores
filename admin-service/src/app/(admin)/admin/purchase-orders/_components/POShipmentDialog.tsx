'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { PO_SHIPMENT_MODES, PO_SHIPMENT_STATUSES, type PoShipmentMode } from '@jeffi/api-contracts'
import { Banner } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import { FormButton, FormField, NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'

// Staff's add/correct form for a purchase order shipment and the status update, both in the kit's dialog. The server
// checks everything again (same rules as the supplier's page); its errors come back by field.

export interface ShipLine { id: string; name: string; unit: string; left: number }
export type ShipValues = Record<string, string>

const FIELDS = ['carrier_name', 'tracking_number', 'tracking_url', 'vehicle_number', 'driver_name', 'driver_phone', 'eway_bill_no', 'dispatched_on', 'expected_on', 'parcels', 'weight_kg', 'note'] as const

export function valuesOf(s: Record<string, any> | null): ShipValues {
  if (!s) return { mode: 'courier' }
  const v: ShipValues = { mode: s.mode }
  for (const f of FIELDS) v[f] = s[f] == null ? '' : String(s[f])
  for (const i of s.items ?? []) v[`qty_${i.po_item_id}`] = String(Number(i.quantity))
  return v
}

async function send(url: string, method: string, body: unknown): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return { ok: true }
  const j = await res.json().catch(() => null)
  return { ok: false, errors: j?.errors ?? { form: 'invalid' } }
}

export function ShipmentDialog({ open, onClose, onSaved, poId, editing, lines, india }: {
  open: boolean
  onClose: () => void
  onSaved: () => void
  poId: string
  editing: Record<string, any> | null
  lines: ShipLine[]
  india: boolean
}) {
  const t = useTranslations('admin.commerce')
  const ts = (k: string, v?: Record<string, string | number>) => t(`purchaseOrders.shipments.${k}`, v)
  const [v, setV] = useState<ShipValues>({ mode: 'courier' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open) {
      setV(valuesOf(editing))
      setErrors({})
    }
  }, [open, editing])
  const set = (k: string) => (val: string) => setV(cur => ({ ...cur, [k]: val }))
  // i18n-keys: admin.commerce.purchaseOrders.shipments.errors.*
  const err = (k: string) => (errors[k] ? ts(`errors.${errors[k]}`) : undefined)
  const mode = (v.mode || 'courier') as PoShipmentMode
  const road = mode !== 'courier'
  const text = (k: (typeof FIELDS)[number], props: Record<string, unknown> = {}) => (
    <FormField label={ts(`field.${k}`)} htmlFor={`ps-${k}`} error={err(k)}>
      <TextInput id={`ps-${k}`} value={v[k] ?? ''} onChange={e => set(k)(e.target.value)} {...props} />
    </FormField>
  )

  async function save() {
    setSaving(true)
    const body: Record<string, unknown> = { mode, lines: lines.filter(l => (v[`qty_${l.id}`] ?? '').trim() !== '').map(l => ({ po_item_id: l.id, quantity: v[`qty_${l.id}`] })) }
    for (const f of FIELDS) body[f] = v[f] ?? ''
    const url = `/api/admin/inventory/po/${poId}/shipments${editing ? `/${editing.id}` : ''}`
    const r = await send(url, editing ? 'PATCH' : 'POST', body)
    setSaving(false)
    if (r.ok) onSaved()
    else setErrors(r.errors)
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={editing ? ts('form.editTitle', { seq: editing.seq }) : ts('form.title')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>{ts('form.cancel')}</FormButton>
          <FormButton type="button" pending={saving} onClick={save}>{ts('form.save')}</FormButton>
        </>
      }
    >
      <div className="space-y-4">
        {errors.form && <div role="alert"><Banner ok={false}>{ts(`errors.${errors.form}`)}</Banner></div>}
        <fieldset className="space-y-2">
          <legend className="mb-1.5 text-xs font-medium text-foreground-secondary">{ts('form.lines')}</legend>
          {lines.map(l => (
            <div key={l.id} className="flex items-center gap-3 rounded-lg border border-border-default px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm text-foreground">{l.name}</p>
                <p className="text-xs text-foreground-muted">{ts('form.left', { count: l.left, unit: l.unit })}</p>
              </div>
              <NumberInput
                className="w-24 shrink-0 text-end" inputMode="decimal" min={0} step="any" aria-label={ts('form.qtyFor', { name: l.name })}
                value={v[`qty_${l.id}`] ?? ''} onChange={e => set(`qty_${l.id}`)(e.target.value)} disabled={l.left <= 0 && !v[`qty_${l.id}`]}
              />
            </div>
          ))}
          {err('lines') && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{err('lines')}</p>}
        </fieldset>
        <FormField label={ts('field.mode')} error={err('mode')}>
          {/* i18n-keys: admin.commerce.purchaseOrders.shipments.mode.* */}
          <SegmentedControl options={PO_SHIPMENT_MODES.map(m => ({ value: m, label: ts(`mode.${m}`) }))} value={mode} onChange={set('mode')} ariaLabel={ts('field.mode')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          {mode !== 'own_vehicle' && text('carrier_name')}
          {text('tracking_number', { dir: 'ltr' })}
          {text('tracking_url', { dir: 'ltr', inputMode: 'url', placeholder: 'https://' })}
          {road && text('vehicle_number', { dir: 'ltr' })}
          {road && text('driver_name')}
          {road && text('driver_phone', { dir: 'ltr', inputMode: 'tel' })}
          {india && text('eway_bill_no', { dir: 'ltr', inputMode: 'numeric' })}
          <FormField label={ts('field.dispatched_on')} htmlFor="ps-dispatched" error={err('dispatched_on')}>
            <DatePicker id="ps-dispatched" value={v.dispatched_on ?? ''} onChange={set('dispatched_on')} clearable />
          </FormField>
          <FormField label={ts('field.expected_on')} htmlFor="ps-expected" error={err('expected_on')}>
            <DatePicker id="ps-expected" value={v.expected_on ?? ''} onChange={set('expected_on')} min={v.dispatched_on || undefined} clearable />
          </FormField>
          {text('parcels', { inputMode: 'numeric' })}
          {text('weight_kg', { inputMode: 'decimal' })}
        </div>
        <FormField label={ts('field.note')} htmlFor="ps-note" error={err('note')}>
          <TextArea id="ps-note" rows={2} value={v.note ?? ''} onChange={e => set('note')(e.target.value)} />
        </FormField>
      </div>
    </Dialog>
  )
}

export function StatusDialog({ open, onClose, onSaved, poId, shipment }: {
  open: boolean
  onClose: () => void
  onSaved: () => void
  poId: string
  shipment: { id: string; seq: number; status: string } | null
}) {
  const t = useTranslations('admin.commerce')
  const ts = (k: string, v?: Record<string, string | number>) => t(`purchaseOrders.shipments.${k}`, v)
  const [status, setStatus] = useState('in_transit')
  const [location, setLocation] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (open && shipment) {
      setStatus(shipment.status === 'created' ? 'in_transit' : shipment.status)
      setLocation('')
      setNote('')
      setError(null)
    }
  }, [open, shipment])
  async function save() {
    if (!shipment) return
    setSaving(true)
    const r = await send(`/api/admin/inventory/po/${poId}/shipments/${shipment.id}/status`, 'POST', { status, location, note })
    setSaving(false)
    if (r.ok) onSaved()
    else setError(Object.values(r.errors)[0] ?? 'invalid')
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={ts('statusForm.title', { seq: shipment?.seq ?? '' })}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose}>{ts('form.cancel')}</FormButton>
          <FormButton type="button" pending={saving} onClick={save}>{ts('statusForm.save')}</FormButton>
        </>
      }
    >
      <div className="space-y-4">
        {error && <div role="alert"><Banner ok={false}>{ts(`errors.${error}`)}</Banner></div>}
        {/* i18n-keys: admin.commerce.purchaseOrders.shipments.status.* */}
        <FormField label={ts('statusForm.status')} htmlFor="pss-status">
          <AdminSelect id="pss-status" value={status} onChange={setStatus} options={PO_SHIPMENT_STATUSES.map(s => ({ value: s, label: ts(`status.${s}`) }))} />
        </FormField>
        <FormField label={ts('statusForm.location')} htmlFor="pss-location">
          <TextInput id="pss-location" value={location} onChange={e => setLocation(e.target.value)} />
        </FormField>
        <FormField label={ts('field.note')} htmlFor="pss-note">
          <TextArea id="pss-note" rows={2} value={note} onChange={e => setNote(e.target.value)} />
        </FormField>
      </div>
    </Dialog>
  )
}

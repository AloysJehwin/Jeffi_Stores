'use client'

import { useEffect, useState } from 'react'
import AdminSelect from '@/components/admin/AdminSelect'
import { api, btnGhost, btnPrimary, inputCls } from '@/components/admin/kit/core'
import { Dialog } from '@/components/admin/kit/dialog'
import type { ActionRequest, ActionResponse, ActionSpec, PickupSlot } from '@/lib/marketplace/fulfilment-contract'
import { useCanWrite } from '@/contexts/AdminScopesContext'

// One dialog for every action that needs input (ActionSpec.needs): reject reason, tracking, packet size, pickup slot.

const REASONS = ['Out of stock', 'Price or listing error', 'Item damaged', 'Cannot dispatch in time', 'Other']
const COURIERS = ['Delhivery', 'Blue Dart', 'DTDC', 'India Post', 'Ecom Express', 'Xpressbees', 'Shadowfax']
const today = () => new Date().toISOString().slice(0, 10)
const EMPTY_PACKET = { weightGrams: '', lengthCm: '', breadthCm: '', heightCm: '' }

const labelCls = 'mb-1 block text-xs font-medium text-foreground-muted'
const slotText = (s: PickupSlot) => {
  const day = new Date(s.start).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
  const end = new Date(s.end).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
  return `${day} to ${end}`
}

export default function MarketplaceActionDialog({
  orderId,
  channelName,
  spec,
  onClose,
  onDone,
}: {
  orderId: string
  channelName: string
  spec: ActionSpec | null
  onClose: () => void
  onDone: (message: string) => void
}) {
  const canWrite = useCanWrite('orders')
  const manual = !!spec?.manualOnly
  const needs = spec?.needs ?? []
  // A step recorded as done on the portal has no packet or slot to send.
  const needsReason = needs.includes('reason')
  const needsTracking = needs.includes('tracking')
  const needsPacket = needs.includes('packet') && !manual
  const needsSlot = needs.includes('pickupSlot') && !manual

  const [preset, setPreset] = useState(REASONS[0])
  const [detail, setDetail] = useState('')
  const [courier, setCourier] = useState('')
  const [trackingNumber, setTrackingNumber] = useState('')
  const [trackingUrl, setTrackingUrl] = useState('')
  const [shipDate, setShipDate] = useState(today())
  const [packet, setPacket] = useState(EMPTY_PACKET)
  const [slots, setSlots] = useState<PickupSlot[] | null>(null)
  const [slotsError, setSlotsError] = useState<string | null>(null)
  const [slotId, setSlotId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!spec) return
    setPreset(REASONS[0])
    setDetail('')
    setCourier('')
    setTrackingNumber('')
    setTrackingUrl('')
    setShipDate(today())
    setPacket(EMPTY_PACKET)
    setSlotId('')
    setSlots(null)
    setSlotsError(null)
    setError(null)
    if (!needsSlot) return
    let live = true
    api<PickupSlot[] | { slots?: PickupSlot[] }>(`/api/admin/orders/${orderId}/marketplace/pickup-slots`).then(r => {
      if (!live) return
      if (!r.ok) return setSlotsError((r.data as { error?: string }).error || 'Could not load pickup slots')
      const list = Array.isArray(r.data) ? r.data : (r.data.slots ?? [])
      setSlots(list)
      if (!list.length) setSlotsError('No pickup slots are available right now.')
    })
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec, orderId])

  if (!spec) return null

  const reason = preset === 'Other' ? detail.trim() : detail.trim() ? `${preset}: ${detail.trim()}` : preset
  const packetOk = Object.values(packet).every(v => Number(v) > 0)
  const valid =
    (!needsReason || reason.length >= 3) &&
    (!needsTracking || (courier.trim().length > 0 && trackingNumber.trim().length > 0)) &&
    (!needsPacket || packetOk) &&
    (!needsSlot || !!slotId)

  async function submit() {
    if (!spec) return
    const body: ActionRequest = { action: spec.action }
    if (manual) body.manual = true
    if (needsReason) body.reason = reason
    if (needsTracking) {
      body.tracking = {
        courier: courier.trim(),
        trackingNumber: trackingNumber.trim(),
        ...(trackingUrl.trim() ? { trackingUrl: trackingUrl.trim() } : {}),
        ...(shipDate ? { shipDate: new Date(`${shipDate}T00:00:00+05:30`).toISOString() } : {}),
      }
    }
    if (needsPacket) body.packet = { weightGrams: Number(packet.weightGrams), lengthCm: Number(packet.lengthCm), breadthCm: Number(packet.breadthCm), heightCm: Number(packet.heightCm) }
    if (needsSlot) body.pickupSlotId = slotId
    setBusy(true)
    setError(null)
    const r = await api<ActionResponse>(`/api/admin/orders/${orderId}/marketplace/action`, { method: 'POST', json: body })
    setBusy(false)
    const data = r.data as ActionResponse
    if (!r.ok || 'error' in data) return setError(('error' in data && data.error) || 'The action failed')
    onDone(data.message || `${spec.label} done.`)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={manual ? `Record ${spec.label.toLowerCase()} (done on portal)` : spec.label}
      description={manual ? `Nothing is sent to ${channelName}. This records a step you already did on its seller portal.` : spec.hint}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !valid || !canWrite} onClick={submit}>
            {busy ? 'Working...' : manual ? 'Record' : spec.label}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {needsReason && (
          <div className="space-y-3">
            <AdminSelect label="Reason" value={preset} onChange={setPreset} options={REASONS.map(r => ({ value: r, label: r }))} />
            <div>
              <label htmlFor="mp-act-detail" className={labelCls}>
                {preset === 'Other' ? 'Reason (required)' : 'Details (optional)'}
              </label>
              <textarea id="mp-act-detail" rows={3} maxLength={400} value={detail} onChange={e => setDetail(e.target.value)} className={inputCls} />
            </div>
          </div>
        )}

        {needsTracking && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="mp-act-courier" className={labelCls}>
                Courier
              </label>
              <input id="mp-act-courier" list="mp-couriers" value={courier} onChange={e => setCourier(e.target.value)} className={inputCls} maxLength={80} />
              <datalist id="mp-couriers">
                {COURIERS.map(c => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="mp-act-awb" className={labelCls}>
                Tracking number
              </label>
              <input id="mp-act-awb" value={trackingNumber} onChange={e => setTrackingNumber(e.target.value)} className={inputCls} maxLength={80} />
            </div>
            <div>
              <label htmlFor="mp-act-url" className={labelCls}>
                Tracking link (optional)
              </label>
              <input id="mp-act-url" type="url" value={trackingUrl} onChange={e => setTrackingUrl(e.target.value)} className={inputCls} placeholder="https://" />
            </div>
            <div>
              <label htmlFor="mp-act-date" className={labelCls}>
                Ship date
              </label>
              <input id="mp-act-date" type="date" max={today()} value={shipDate} onChange={e => setShipDate(e.target.value)} className={inputCls} />
            </div>
          </div>
        )}

        {needsPacket && (
          <div>
            <p className={labelCls}>Packed parcel</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['weightGrams', 'Weight (g)'],
                  ['lengthCm', 'Length (cm)'],
                  ['breadthCm', 'Breadth (cm)'],
                  ['heightCm', 'Height (cm)'],
                ] as const
              ).map(([k, text]) => (
                <div key={k}>
                  <label htmlFor={`mp-act-${k}`} className={labelCls}>
                    {text}
                  </label>
                  <input id={`mp-act-${k}`} type="number" min={1} step="any" inputMode="decimal" value={packet[k]} onChange={e => setPacket(p => ({ ...p, [k]: e.target.value }))} className={inputCls} />
                </div>
              ))}
            </div>
          </div>
        )}

        {needsSlot && (
          <fieldset>
            <legend className={labelCls}>Pickup slot</legend>
            {slotsError ? (
              <p className="text-sm text-foreground-muted">{slotsError}</p>
            ) : !slots ? (
              <p className="text-sm text-foreground-muted">Loading slots...</p>
            ) : (
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {slots.map(s => (
                  <label
                    key={s.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${slotId === s.id ? 'border-accent-500 text-foreground' : 'border-border-default text-foreground-muted hover:text-foreground'}`}
                  >
                    <input type="radio" name="mp-slot" value={s.id} checked={slotId === s.id} onChange={() => setSlotId(s.id)} />
                    {slotText(s)}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        )}

        {error && (
          <p role="alert" className="rounded-lg border border-red-500/40 px-3 py-2 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}

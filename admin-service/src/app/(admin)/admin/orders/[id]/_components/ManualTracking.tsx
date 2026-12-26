'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ListPlus, Pencil, Trash2, Truck } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import DateTimePicker from '@/components/ui/DateTimePicker'
import { Badge, Dialog, FormButton, FormField, TextArea, TextInput } from '@/components/admin/kit'
import { phoneIcon, phonePair } from '@/components/admin/kit/phone-icon'
import { useActionToast } from '@/components/admin/kit/toast'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { fromZonedWall, zonedWall } from '@admin/app/(admin)/admin/coupons/_lib/store-clock'
import {
  MAX_CARRIER_NAME, MAX_LOCATION, MAX_NOTE, MAX_TRACKING_NUMBER, carrierById, carrierByName, carriersFor, isAutoTrackingLink, isTrackingUrl, trackingLink,
} from '@/lib/shipping/manual-carriers'
import { SHIPMENT_STATUSES, SHIPMENT_STATUS_LABELS, type ShipmentStatus } from '@/lib/shipping/shipment-status'

// Own-carrier tracking on the order page: the header actions (add or edit the tracking, add an update) and the card's
// list of updates, each fixable or deletable. The server re-applies the timeline after every write.

export interface ManualShipment {
  carrier: string
  number: string
  url: string | null
}

export interface ManualUpdateRow {
  id: string
  status: ShipmentStatus
  location: string | null
  note: string | null
  happenedAt: string
  source: 'merchant' | 'aggregator'
  needsAttention?: boolean
}

const OTHER = 'other'
const pill = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'
const pillIcon = 'control-md control-icon border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground'
const rowIcon = 'control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary'

/** "YYYY-MM-DDTHH:mm" in the browser's time zone, the picker's format. */
function localDT(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

// The picker's clock: the store's abroad, the browser's in India as before.
function usePickerClock() {
  const region = useStoreConfig().region
  const zone = region?.isIndia === false ? region.timeZone : null
  return {
    wall: (at: Date | string) => (zone ? zonedWall(zone, at) : localDT(new Date(at))),
    moment: (typed: string) => (zone ? fromZonedWall(zone, typed) : new Date(typed).toISOString()),
  }
}

function useWrite() {
  const t = useTranslations('admin.commerce')
  const router = useRouter()
  const toast = useActionToast()
  const [sending, setSending] = useState(false)
  const [refreshing, startTransition] = useTransition()
  async function send(url: string, method: string, body: unknown, done: string, after?: () => void) {
    setSending(true)
    const res = await fetch(url, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    }).catch(() => null)
    const data = await res?.json().catch(() => null)
    if (!res?.ok) {
      setSending(false)
      toast.error(data?.error || t('orders.tracking.failed'))
      return
    }
    toast.success(done)
    // Closes with the redrawn page.
    startTransition(() => {
      after?.()
      setSending(false)
      router.refresh()
    })
  }
  return { send, busy: sending || refreshing }
}

function useStatusLabel() {
  const tc = useTranslations('checkout')
  return (s: ShipmentStatus) => tc(`tracking.status.${SHIPMENT_STATUS_LABELS[s].key}`)
}

/** Adds or edits the own-carrier tracking; the packing station opens it too, onSaved reloading its lists. */
export function TrackingDialog({ orderId, shipment, onClose, onSaved }: { orderId: string; shipment: ManualShipment | null; onClose: () => void; onSaved?: () => void }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const confirm = useConfirm()
  const { send, busy } = useWrite()
  const known = shipment ? carrierByName(shipment.carrier) : null
  const [carrierId, setCarrierId] = useState(shipment ? (known?.id ?? OTHER) : '')
  const [name, setName] = useState(shipment && !known ? shipment.carrier : '')
  const [number, setNumber] = useState(shipment?.number ?? '')
  // The link follows the carrier and number until it is typed over.
  const [url, setUrl] = useState(shipment?.url ?? '')
  const [ownUrl, setOwnUrl] = useState(!!shipment && !isAutoTrackingLink(known, shipment.number, shipment.url))
  const clock = usePickerClock()
  const [shippedAt, setShippedAt] = useState(() => clock.wall(new Date()))

  const carrier = carrierById(carrierId)
  const country = useStoreConfig().region?.country
  const link = ownUrl ? url : (trackingLink(carrier, number, country) ?? '')
  const carrierName = carrierId === OTHER ? name.trim() : (carrier?.name ?? '')
  const badLink = !!link.trim() && !isTrackingUrl(link.trim())
  const ready = !!carrierName && !!number.trim() && !badLink && (!!shipment || !!shippedAt)

  // The store's home carriers first. Those without a link are India's own.
  const india = useStoreIsIndia()
  const options = [...carriersFor(country).filter(c => india || c.url || c === known).map(c => ({ value: c.id, label: c.name })), { value: OTHER, label: t('orders.tracking.otherCarrier') }]

  function save(e: React.FormEvent) {
    e.preventDefault()
    if (!ready || busy) return
    const body = {
      carrier: carrierName,
      trackingNumber: number.trim(),
      trackingUrl: link.trim() || null,
      ...(shipment ? {} : { shippedAt: clock.moment(shippedAt) }),
    }
    send(`/api/admin/orders/${orderId}/manual-tracking`, 'PUT', body, t('orders.tracking.saved'), () => {
      onClose()
      onSaved?.()
    })
  }

  async function remove() {
    const ok = await confirm({
      title: t('orders.tracking.removeTitle'),
      message: t('orders.tracking.removeMessage'),
      confirmLabel: t('orders.tracking.remove'),
      variant: 'danger',
    })
    if (ok) send(`/api/admin/orders/${orderId}/manual-tracking`, 'DELETE', undefined, t('orders.tracking.removed'), onClose)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={shipment ? t('orders.tracking.editTracking') : t('orders.tracking.addTracking')}
      description={shipment ? undefined : t('orders.tracking.addDescription')}
      footer={
        <>
          {shipment && (
            <button type="button" onClick={remove} disabled={busy} className="control-md me-auto font-medium text-red-600 hover:text-red-700 disabled:opacity-50">
              {t('orders.tracking.remove')}
            </button>
          )}
          <FormButton type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="submit" form="manual-tracking-form" disabled={!ready} pending={busy} pendingLabel={t('orders.tracking.saving')}>
            {tc('actions.save')}
          </FormButton>
        </>
      }
    >
      <form id="manual-tracking-form" onSubmit={save} noValidate className="space-y-4">
        <FormField label={t('orders.tracking.carrier')} htmlFor="manual-carrier" required>
          <AdminSelect
            id="manual-carrier"
            ariaLabel={t('orders.tracking.carrier')}
            placeholder={t('orders.tracking.carrierPlaceholder')}
            options={options}
            value={carrierId}
            onChange={v => {
              setCarrierId(v)
              setOwnUrl(false)
            }}
          />
        </FormField>
        {carrierId === OTHER && (
          <FormField label={t('orders.tracking.carrierName')} htmlFor="manual-carrier-name" required>
            <TextInput id="manual-carrier-name" value={name} onChange={e => setName(e.target.value)} maxLength={MAX_CARRIER_NAME} autoFocus />
          </FormField>
        )}
        <FormField label={t('orders.tracking.number')} htmlFor="manual-tracking-number" required>
          <TextInput id="manual-tracking-number" value={number} onChange={e => setNumber(e.target.value)} maxLength={MAX_TRACKING_NUMBER} autoComplete="off" />
        </FormField>
        <FormField
          label={t('orders.tracking.link')}
          htmlFor="manual-tracking-link"
          hint={t('orders.tracking.linkHint')}
          error={badLink ? t('orders.tracking.badLink') : undefined}
        >
          <TextInput
            id="manual-tracking-link"
            type="url"
            inputMode="url"
            value={link}
            onChange={e => {
              setUrl(e.target.value)
              setOwnUrl(true)
            }}
            placeholder="https://"
          />
        </FormField>
        {!shipment && (
          <FormField label={t('orders.tracking.shippedAt')} hint={t('orders.tracking.shippedAtHint')} required>
            <DateTimePicker value={shippedAt} onChange={setShippedAt} max={clock.wall(new Date())} className="w-full" />
          </FormField>
        )}
      </form>
    </Dialog>
  )
}

function UpdateDialog({ orderId, update, onClose }: { orderId: string; update: ManualUpdateRow | null; onClose: () => void }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const statusLabel = useStatusLabel()
  const { send, busy } = useWrite()
  const clock = usePickerClock()
  const [initialAt] = useState(() => clock.wall(update ? update.happenedAt : new Date()))
  const [status, setStatus] = useState<string>(update?.status ?? '')
  const [at, setAt] = useState(initialAt)
  const [location, setLocation] = useState(update?.location ?? '')
  const [note, setNote] = useState(update?.note ?? '')
  // Abroad an exception (a customs hold, a refused parcel) keeps the status and is marked for staff.
  const abroad = !useStoreIsIndia()
  const [attention, setAttention] = useState(!!update?.needsAttention)
  const ready = !!status && !!at

  function save(e: React.FormEvent) {
    e.preventDefault()
    if (!ready || busy) return
    const body = {
      status,
      // An untouched time keeps its seconds.
      ...(update && at === initialAt ? {} : { happenedAt: clock.moment(at) }),
      location: location.trim() || null,
      note: note.trim() || null,
      ...(abroad ? { needsAttention: attention } : {}),
    }
    if (update) send(`/api/admin/orders/${orderId}/tracking-updates/${update.id}`, 'PATCH', body, t('orders.tracking.updateSaved'), onClose)
    else send(`/api/admin/orders/${orderId}/tracking-updates`, 'POST', body, t('orders.tracking.updateAdded'), onClose)
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={update ? t('orders.tracking.editUpdate') : t('orders.tracking.addUpdate')}
      description={update ? undefined : t('orders.tracking.addUpdateDescription')}
      footer={
        <>
          <FormButton type="button" variant="secondary" onClick={onClose} disabled={busy}>
            {tc('actions.cancel')}
          </FormButton>
          <FormButton type="submit" form="tracking-update-form" disabled={!ready} pending={busy} pendingLabel={t('orders.tracking.saving')}>
            {tc('actions.save')}
          </FormButton>
        </>
      }
    >
      <form id="tracking-update-form" onSubmit={save} noValidate className="space-y-4">
        <FormField label={t('orders.tracking.status')} htmlFor="tracking-update-status" required>
          <AdminSelect
            id="tracking-update-status"
            ariaLabel={t('orders.tracking.status')}
            placeholder={t('orders.tracking.statusPlaceholder')}
            options={SHIPMENT_STATUSES.map(s => ({ value: s, label: statusLabel(s) }))}
            value={status}
            onChange={setStatus}
          />
        </FormField>
        <FormField label={t('orders.tracking.happenedAt')} required>
          <DateTimePicker value={at} onChange={setAt} max={clock.wall(new Date())} className="w-full" />
        </FormField>
        <FormField label={t('orders.tracking.location')} htmlFor="tracking-update-location">
          <TextInput id="tracking-update-location" value={location} onChange={e => setLocation(e.target.value)} maxLength={MAX_LOCATION} placeholder={t('orders.tracking.locationPlaceholder')} />
        </FormField>
        <FormField label={t('orders.tracking.note')} htmlFor="tracking-update-note" hint={t('orders.tracking.noteHint')}>
          <TextArea id="tracking-update-note" value={note} onChange={e => setNote(e.target.value)} maxLength={MAX_NOTE} rows={3} />
        </FormField>
        {abroad && (
          <div>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" checked={attention} onChange={e => setAttention(e.target.checked)} className="h-4 w-4 shrink-0 accent-accent-500" />
              {t('orders.tracking.needsAttention')}
            </label>
            <p className="mt-1 ps-6 text-xs text-foreground-muted">{t('orders.tracking.needsAttentionHint')}</p>
          </div>
        )}
      </form>
    </Dialog>
  )
}

/** Header actions: "Add tracking" on an order without a shipment; "Add update" and edit on one shipped this way. */
export function ManualTrackingActions({ orderId, shipment, canAdd }: { orderId: string; shipment: ManualShipment | null; canAdd: boolean }) {
  const t = useTranslations('admin.commerce')
  const [open, setOpen] = useState<'tracking' | 'update' | null>(null)
  if (!shipment && !canAdd) return null
  return (
    <RequireWrite scope="orders:write">
      {shipment ? (
        <span className={phonePair}>
          <button type="button" onClick={() => setOpen('update')} title={t('orders.tracking.addUpdate')} aria-label={t('orders.tracking.addUpdate')} className={`${pill} ${phoneIcon}`}>
            <ListPlus className="h-4 w-4" /> {t('orders.tracking.addUpdate')}
          </button>
          <button type="button" onClick={() => setOpen('tracking')} title={t('orders.tracking.editTracking')} aria-label={t('orders.tracking.editTracking')} className={pillIcon}>
            <Pencil className="h-4 w-4" />
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setOpen('tracking')} title={t('orders.tracking.addTracking')} aria-label={t('orders.tracking.addTracking')} className={`${pill} ${phoneIcon}`}>
          <Truck className="h-4 w-4" /> {t('orders.tracking.addTracking')}
        </button>
      )}
      {open === 'tracking' && <TrackingDialog orderId={orderId} shipment={shipment} onClose={() => setOpen(null)} />}
      {open === 'update' && <UpdateDialog orderId={orderId} update={null} onClose={() => setOpen(null)} />}
    </RequireWrite>
  )
}

/** The updates of an own-carrier shipment, newest first, each with fix and delete. */
export function ManualTrackingUpdates({ orderId, updates, canWrite }: { orderId: string; updates: ManualUpdateRow[]; canWrite: boolean }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const statusLabel = useStatusLabel()
  const confirm = useConfirm()
  const { send, busy } = useWrite()
  const [editing, setEditing] = useState<ManualUpdateRow | null>(null)

  async function remove(u: ManualUpdateRow) {
    const ok = await confirm({
      title: t('orders.tracking.deleteTitle'),
      message: t('orders.tracking.deleteMessage', { status: statusLabel(u.status) }),
      confirmLabel: t('orders.tracking.delete'),
      variant: 'danger',
    })
    if (ok) send(`/api/admin/orders/${orderId}/tracking-updates/${u.id}`, 'DELETE', undefined, t('orders.tracking.updateDeleted'))
  }

  return (
    <div className="mt-4 border-t border-border-default pt-3">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('orders.tracking.updates')}</p>
      {updates.length === 0 ? (
        <p className="text-sm text-foreground-muted">{t('orders.tracking.noUpdates')}</p>
      ) : (
        <ol className="space-y-2">
          {updates.map(u => (
            <li key={u.id} data-list-card="" className="flex items-start justify-between gap-2 rounded-lg border border-border-default p-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-medium text-foreground">{statusLabel(u.status)}</p>
                  {u.needsAttention && <Badge tone="red">{t('orders.tracking.needsAttention')}</Badge>}
                </div>
                <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">
                  {[f.date(u.happenedAt, { dateStyle: 'medium', timeStyle: 'short' }), u.location, u.source === 'aggregator' ? t('orders.tracking.fromService') : null].filter(Boolean).join(' · ')}
                </p>
                {u.note && <p className="mt-1 whitespace-pre-line text-sm text-foreground-secondary [overflow-wrap:anywhere]">{u.note}</p>}
              </div>
              {canWrite && (
                <RequireWrite scope="orders:write">
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" onClick={() => setEditing(u)} disabled={busy} title={t('orders.tracking.editUpdate')} aria-label={t('orders.tracking.editUpdate')} className={`${rowIcon} hover:text-foreground`}>
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button type="button" onClick={() => remove(u)} disabled={busy} title={t('orders.tracking.delete')} aria-label={t('orders.tracking.delete')} className={`${rowIcon} hover:text-red-600`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </RequireWrite>
              )}
            </li>
          ))}
        </ol>
      )}
      {editing && <UpdateDialog orderId={orderId} update={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

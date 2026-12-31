'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Ban, ExternalLink, Paperclip, PackageCheck, Pencil, Plus, Truck } from 'lucide-react'
import { fillTrackingUrl, isPoShipmentLate, PO_SHIPPABLE } from '@jeffi/api-contracts'
import { ActionCorner, Badge } from '@/components/admin/kit/core'
import { Fact, Facts } from '@/components/admin/kit/facts'
import { Card } from '@/components/admin/kit/layout'
import { StatusBadge, SHIPMENT_STATUS, type StatusMap } from '@/components/admin/kit/status'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useToast } from '@/contexts/ToastContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import Ltr from '@/components/ui/Ltr'
import IconButton from '@/components/ui/IconButton'
import { ShipmentDialog, StatusDialog, type ShipLine } from './POShipmentDialog'

// A purchase order's shipments in its detail view: what the supplier (or staff) said is on the way, its tracking,
// papers and timeline; staff add or correct one, record a status, add a paper, call it off, or receive the goods
// against it (the receive form opens filled with the shipment's quantities).

export interface PoLineInfo { id: string; name: string; unit: string }

interface Shipment {
  id: string; seq: number; mode: string; carrier_name: string | null; tracking_number: string | null; tracking_url: string | null
  vehicle_number: string | null; driver_name: string | null; eway_bill_no: string | null; dispatched_on: string | null; expected_on: string | null
  parcels: number | null; weight_kg: string | null; note: string | null; status: string; needs_attention: boolean; created_by: string
  received_at: string | null; cancelled_at: string | null
  items: Array<{ po_item_id: string; quantity: string }>
  documents: Array<{ id: string; kind: string; file_name: string }>
  events: Array<{ id: string; kind: string; status: string | null; location: string | null; note: string | null; happened_at: string; source: string }>
}

type Data = { status: string; today: string; shipments: Shipment[]; lines: Array<{ po_item_id: string; ordered: number; left: number }> }

const toBase64 = (f: File) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader()
    r.onload = () => ok(String(r.result))
    r.onerror = () => no(r.error)
    r.readAsDataURL(f)
  })

export default function POShipments({ poId, lines, india, onReceive }: {
  poId: string
  lines: PoLineInfo[]
  india: boolean
  onReceive: (shipment: { id: string; seq: number; items: Array<{ po_item_id: string; quantity: number }> }) => void
}) {
  const t = useTranslations('admin.commerce')
  const ts = (k: string, v?: Record<string, string | number>) => t(`purchaseOrders.shipments.${k}`, v)
  const canWrite = useCanWrite('inventory')
  const fmt = useStoreFormatters()
  const confirm = useConfirm()
  const { showToast } = useToast()
  const [data, setData] = useState<Data | null>(null)
  const [editing, setEditing] = useState<Shipment | null | 'new'>(null)
  const [statusFor, setStatusFor] = useState<Shipment | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const uploadFor = useRef<Shipment | null>(null)

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/inventory/po/${poId}/shipments`)
    if (res.ok) setData(await res.json())
  }, [poId])
  useEffect(() => void load(), [load])
  useLiveRefresh(tables => {
    if (!tables.length || tables.some(x => x.startsWith('po_shipment'))) void load()
  })

  if (!data) return null
  const open = (PO_SHIPPABLE as readonly string[]).includes(data.status)
  const anyLeft = data.lines.some(l => l.left > 0)
  const info = (id: string) => lines.find(l => l.id === id) ?? { id, name: '—', unit: '' }
  // i18n-keys: admin.commerce.purchaseOrders.shipments.status.*
  const map: StatusMap = Object.fromEntries(Object.entries(SHIPMENT_STATUS).map(([k, v]) => [k, { ...v, label: ts(`status.${k}`) }]))
  const formLines = (s: Shipment | null): ShipLine[] =>
    data.lines.map(l => {
      const mine = s?.items.find(i => i.po_item_id === l.po_item_id)
      return { id: l.po_item_id, name: info(l.po_item_id).name, unit: info(l.po_item_id).unit, left: l.left + (mine && !s?.cancelled_at ? Number(mine.quantity) : 0) }
    })
  const done = () => {
    setEditing(null)
    setStatusFor(null)
    void load()
  }

  async function callOff(s: Shipment) {
    if (!(await confirm({ title: ts('callOff.title', { seq: s.seq }), message: ts('callOff.message'), confirmLabel: ts('callOff.confirm'), variant: 'danger' }))) return
    const res = await fetch(`/api/admin/inventory/po/${poId}/shipments/${s.id}/cancel`, { method: 'POST' })
    if (!res.ok) showToast(ts('errors.saveFailed'), 'error')
    void load()
  }

  async function upload(file: File | undefined) {
    const s = uploadFor.current
    if (!file || !s) return
    const res = await fetch(`/api/admin/inventory/po/${poId}/shipments/${s.id}/documents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'other', name: file.name, data: await toBase64(file) }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => null)
      showToast(ts(`errors.${Object.values<string>(j?.errors ?? {})[0] ?? 'saveFailed'}`), 'error')
    }
    if (fileRef.current) fileRef.current.value = ''
    void load()
  }

  return (
    <Card
      title={ts('title')}
      action={canWrite && open && anyLeft ? <IconButton icon={Plus} label={ts('add')} variant="accent" onClick={() => setEditing('new')} /> : undefined}
    >
      {data.shipments.length === 0 && <p className="text-sm text-foreground-muted">{ts(open ? 'empty' : 'none')}</p>}
      <div className="space-y-3">
        {data.shipments.map(s => {
          const late = isPoShipmentLate(s, data.today)
          const link = fillTrackingUrl(s.tracking_url, s.tracking_number)
          const live = !s.received_at && !s.cancelled_at
          return (
            <div key={s.id} className="rounded-xl border border-border-default">
              <div className="flex items-start justify-between gap-3 rounded-t-xl border-b border-border-default bg-surface-secondary px-3 py-2 sm:px-4">
                <div className="min-w-0 flex-1 self-center">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-semibold text-foreground">{ts('seq', { seq: s.seq })}</span>
                    {s.cancelled_at ? <Badge>{ts('state.cancelled')}</Badge>
                      : s.received_at ? <Badge tone="green">{ts('state.received')}</Badge>
                      : <StatusBadge status={s.status} map={map} />}
                    {late && <Badge tone="red">{ts('state.late')}</Badge>}
                    {s.needs_attention && live && <Badge tone="amber">{ts('state.attention')}</Badge>}
                  </div>
                  <p className="text-xs text-foreground-muted">{ts(`by.${s.created_by}`)}</p>
                </div>
                {canWrite && live && (
                  <ActionCorner
                    className="flex shrink-0 items-center gap-1"
                    primary={open && <IconButton icon={PackageCheck} label={ts('receive')} variant="accent" onClick={() => onReceive({ id: s.id, seq: s.seq, items: s.items.map(i => ({ po_item_id: i.po_item_id, quantity: Number(i.quantity) })) })} />}
                  >
                    <IconButton icon={Truck} label={ts('updateStatus')} onClick={() => setStatusFor(s)} />
                    <IconButton icon={Paperclip} label={ts('addPaper')} onClick={() => { uploadFor.current = s; fileRef.current?.click() }} />
                    <IconButton icon={Pencil} label={ts('correct')} onClick={() => setEditing(s)} />
                    <IconButton icon={Ban} label={ts('callOff.action')} variant="danger" onClick={() => void callOff(s)} />
                  </ActionCorner>
                )}
              </div>
              <div className="grid grid-cols-1 gap-x-8 gap-y-4 p-3 sm:p-4 md:grid-cols-2">
                <Facts>
                  {/* i18n-keys: admin.commerce.purchaseOrders.shipments.mode.* */}
                  <Fact label={ts('field.mode')} value={ts(`mode.${s.mode}`)} />
                  <Fact label={ts('field.carrier_name')} value={s.carrier_name} />
                  <Fact label={ts('field.tracking_number')} value={s.tracking_number && (link
                    ? <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="text-accent-500 underline"><Ltr>{s.tracking_number}</Ltr><ExternalLink className="ms-1 inline h-3 w-3" aria-hidden /></a>
                    : <Ltr>{s.tracking_number}</Ltr>)} />
                  <Fact label={ts('field.vehicle_number')} value={s.vehicle_number && <Ltr>{s.vehicle_number}</Ltr>} />
                  <Fact label={ts('field.driver_name')} value={s.driver_name} />
                  {india && <Fact label={ts('field.eway_bill_no')} value={s.eway_bill_no && <Ltr>{s.eway_bill_no}</Ltr>} />}
                  <Fact label={ts('field.dispatched_on')} value={s.dispatched_on && fmt.date(s.dispatched_on)} />
                  <Fact label={ts('field.expected_on')} value={s.expected_on && fmt.date(s.expected_on)} />
                  <Fact label={ts('field.parcels')} value={s.parcels != null && fmt.number(s.parcels)} />
                  <Fact label={ts('field.weight_kg')} value={s.weight_kg != null && fmt.number(Number(s.weight_kg))} />
                  <Fact block label={ts('field.note')} value={s.note} />
                </Facts>
                <div className="min-w-0 space-y-4">
                  <Facts>
                    {s.items.map(i => (
                      <Fact
                        key={i.po_item_id}
                        label={<span className="text-foreground">{info(i.po_item_id).name}</span>}
                        value={<>{fmt.number(Number(i.quantity))} <span className="text-xs text-foreground-muted">{info(i.po_item_id).unit}</span></>}
                      />
                    ))}
                  </Facts>
                  {s.documents.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {/* i18n-keys: admin.commerce.purchaseOrders.shipments.doc.* */}
                      {s.documents.map(d => (
                        <a key={d.id} href={`/api/admin/inventory/po/${poId}/shipments/${s.id}/documents/${d.id}`} target="_blank" rel="noopener" className="inline-flex h-control max-w-full items-center gap-1.5 rounded-lg border border-border-default px-2.5 text-xs text-foreground-secondary hover:bg-surface-secondary">
                          <Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{ts(`doc.${d.kind}`)} · {d.file_name}</span>
                        </a>
                      ))}
                    </div>
                  )}
                  {s.events.length > 0 && (
                    <ol className="space-y-1.5 border-s border-border-default ps-3">
                      {/* i18n-keys: admin.commerce.purchaseOrders.shipments.event.* */}
                      {s.events.slice(0, 6).map(e => (
                        <li key={e.id} className="text-xs text-foreground-secondary">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="min-w-0 break-words">
                              <span className="text-foreground">{e.kind === 'status' && e.status ? ts(`status.${e.status}`) : ts(`event.${e.kind}`)}</span>
                              {e.location && <> · {e.location}</>}
                            </span>
                            <time dateTime={e.happened_at} className="shrink-0 whitespace-nowrap tabular-nums text-foreground-muted">{fmt.dateTime(e.happened_at)}</time>
                          </div>
                          {e.note && e.kind !== 'edited' && <p className="break-words text-foreground-muted">{e.note}</p>}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={e => void upload(e.target.files?.[0])} />
      <ShipmentDialog open={editing !== null} onClose={() => setEditing(null)} onSaved={done} poId={poId} editing={editing === 'new' ? null : editing} lines={formLines(editing === 'new' ? null : editing)} india={india} />
      <StatusDialog open={!!statusFor} onClose={() => setStatusFor(null)} onSaved={done} poId={poId} shipment={statusFor} />
    </Card>
  )
}

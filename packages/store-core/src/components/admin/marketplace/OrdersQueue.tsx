'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { Check, ClipboardList, FileText, Package, PackageCheck, Search, Send, Tag, Truck, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import MobileCard from '@/components/admin/MobileCard'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { Badge, api, btnGhost, btnPrimary, inputCls, money } from '@/components/admin/kit/core'
import { DataTable, type BulkAction, type DataCol } from '@/components/admin/kit/data-table'
import { Dialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { ap } from '@/lib/shared/admin-path'
import type { QueueBucket, QueueOrderRow } from '@/lib/marketplace/console'
import type { ChannelCounts, FulfilmentAction } from '@/lib/marketplace/fulfilment-contract'
import type { OrderChannel } from '@/lib/marketplace/types'
import { CHANNEL_NAME, Countdown, LOGISTICS_LABEL, StatusPill, useNow, type QueueChannel } from './queue-shared'

// The marketplace orders queue: New (accept by) -> To pack -> Ready to dispatch -> Shipped, plus
// cancelled / returned. Actions go to the marketplace first; labels, invoices and manifests come
// from the marketplace (kept in the store's bucket after the first download). AJIO has no seller API:
// outside mock its steps only record, and it offers no documents or manifests.

const BUCKETS: { id: QueueBucket; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'to_pack', label: 'To pack' },
  { id: 'rtd', label: 'Ready to dispatch' },
  { id: 'shipped', label: 'Shipped' },
  { id: 'closed', label: 'Cancelled / returned' },
]
const MANIFEST_MAX = 250
const REASONS = ['Out of stock', 'Price or listing error', 'Item damaged', 'Cannot dispatch in time', 'Other']

type Action = FulfilmentAction
type Doc = 'label' | 'invoice' | 'manifest'
const VERB: Record<Action, string> = {
  accept: 'Accepted',
  reject: 'Rejected',
  pack: 'Packed',
  ready_to_dispatch: 'Marked ready to dispatch',
  ship: 'Marked shipped',
  mark_delivered: 'Marked delivered',
}

interface ActionResponse {
  ok?: boolean
  done?: number
  results?: { id: string; ok: boolean; error?: string }[]
}

/** What the queue's console endpoint returns; the cross-channel one adds channelCounts and per-channel modes. */
export interface QueueConsoleData {
  orders: QueueOrderRow[]
  counts: Record<QueueBucket, number>
  channelCounts?: ChannelCounts
  modes?: Partial<Record<OrderChannel, 'live' | 'sandbox' | 'mock'>>
}

// Rows from the per-channel consoles carry no `actions`; derive the old status-based set for them.
function actionsOf(r: QueueOrderRow, channel: QueueChannel): FulfilmentAction[] {
  if (r.actions) return r.actions
  const out: FulfilmentAction[] = []
  if (r.status === 'created') out.push('accept')
  if (r.status === 'accepted' && channel !== 'myntra') out.push('pack')
  if (r.status === 'packed' || (r.status === 'accepted' && channel === 'myntra')) out.push('ready_to_dispatch')
  if (r.status === 'created' || r.status === 'accepted') out.push('reject')
  return out
}

// Steps that need tracking, a packet size or a pickup slot are done on the order page, which has the forms.
const needsForm = (r: QueueOrderRow, a: Action) => a === 'ship' || (r.channel === 'amazon' && (a === 'pack' || a === 'ready_to_dispatch'))

export default function OrdersQueue({
  channel,
  base: baseProp,
  onLoaded,
}: {
  channel: QueueChannel
  /** API base; defaults to the channel's own console, or the cross-channel one for 'all'. */
  base?: string
  onLoaded?: (data: QueueConsoleData) => void
}) {
  const all = channel === 'all'
  const name = all ? 'marketplace' : CHANNEL_NAME[channel]
  const base = baseProp ?? (all ? '/api/admin/orders/marketplace' : `/api/admin/${channel}`)
  const scope = all ? 'orders:write' : `${channel}_orders:write`
  const nameOf = (r: QueueOrderRow) => CHANNEL_NAME[r.channel ?? (all ? 'amazon' : channel)]
  const [bucket, setBucket] = useState<QueueBucket>('new')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [rows, setRows] = useState<QueueOrderRow[]>([])
  const [counts, setCounts] = useState<Record<QueueBucket, number> | null>(null)
  const [modes, setModes] = useState<QueueConsoleData['modes']>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState<QueueOrderRow[] | null>(null)
  const canWrite = useCanWrite(scope)
  const toast = useActionToast()
  const now = useNow()
  const ajioByFile = modes?.ajio !== 'mock'
  const byFile = channel === 'ajio' && ajioByFile

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  const load = useCallback(async () => {
    const params = new URLSearchParams({ view: 'orders', bucket })
    if (search) params.set('q', search)
    if (all || baseProp) params.set('channel', channel)
    const r = await api<QueueConsoleData>(`${base}/console?${params}`)
    setLoading(false)
    if (!r.ok) return setError(r.data.error || 'Could not load orders')
    setError(null)
    setRows(r.data.orders)
    setCounts(r.data.counts)
    setModes(r.data.modes)
    onLoaded?.(r.data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, bucket, search, channel, all, baseProp])
  useEffect(() => {
    setLoading(true)
    load()
  }, [load])

  async function act(action: Action, list: QueueOrderRow[], reason?: string): Promise<boolean> {
    if (!list.length) return false
    setBusy(`${action}:${list.length === 1 ? list[0].id : 'bulk'}`)
    const r = await api<ActionResponse>(`${base}/orders/action`, { method: 'POST', json: { action, ids: list.map(o => o.id), reason } })
    setBusy(null)
    const failed = r.data.results?.filter(x => !x.ok) ?? []
    const done = r.data.done ?? (r.data.results ? r.data.results.length - failed.length : list.length)
    if (!r.ok) toast.error(r.data.error || 'Request failed')
    else if (failed.length) toast.warning(`${VERB[action]} ${done}; ${failed.length} failed: ${failed[0].error ?? 'unknown error'}`)
    else toast.success(`${VERB[action]} ${list.length === 1 ? `order ${list[0].external_order_id}` : `${done} orders`}.`)
    await load()
    return r.ok
  }

  async function manifest(list: QueueOrderRow[]) {
    if (list.length > MANIFEST_MAX) return toast.error(`A manifest takes at most ${MANIFEST_MAX} packets; ${list.length} are selected.`)
    setBusy('manifest')
    const r = await api<{ manifestId?: string; packets?: number }>(`${base}/manifest`, { method: 'POST', json: { ids: list.map(o => o.id) } })
    setBusy(null)
    if (r.ok) toast.success(`Manifest ${r.data.manifestId} created for ${r.data.packets} packet${r.data.packets === 1 ? '' : 's'}.`)
    else toast.error(r.data.error || 'Could not create the manifest')
    await load()
  }

  async function download(row: QueueOrderRow, kind: Doc) {
    setBusy(`${kind}:${row.id}`)
    try {
      const res = await fetch(`${base}/orders/${row.id}/document?kind=${kind}`, { credentials: 'include', headers: { 'x-requested-with': 'fetch' } })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        return toast.error(data.error || `Could not get the ${kind}`)
      }
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `${nameOf(row)}-${kind}-${row.external_order_id}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } finally {
      setBusy(null)
    }
  }

  const rowActions = (r: QueueOrderRow): RowAction[] => {
    const noDocs = ((r.channel ?? channel) as string) === 'ajio' && ajioByFile
    const docs = !noDocs && r.status !== 'created' && r.status !== 'rejected'
    const rowScope = all ? `${r.channel}_orders:write` : scope
    const can = (a: Action) => actionsOf(r, channel).includes(a)
    const orderHref = r.order_id ? ap(`/admin/orders/${r.order_id}/view`) : undefined
    const direct = (a: Action) => can(a) && !needsForm(r, a)
    const viaPage = (a: Action) => can(a) && needsForm(r, a) && !!orderHref
    return [
      { key: 'accept', label: 'Accept', icon: Check, variant: 'accent', scope: rowScope, hidden: !direct('accept'), busy: busy === `accept:${r.id}`, onSelect: () => void act('accept', [r]) },
      { key: 'pack', label: 'Mark packed', icon: Package, scope: rowScope, hidden: !direct('pack'), busy: busy === `pack:${r.id}`, onSelect: () => void act('pack', [r]) },
      { key: 'rtd', label: 'Ready to dispatch', icon: Truck, variant: 'accent', scope: rowScope, hidden: !direct('ready_to_dispatch'), busy: busy === `ready_to_dispatch:${r.id}`, onSelect: () => void act('ready_to_dispatch', [r]) },
      { key: 'deliver', label: 'Mark delivered', icon: PackageCheck, scope: rowScope, hidden: !direct('mark_delivered'), busy: busy === `mark_delivered:${r.id}`, onSelect: () => void act('mark_delivered', [r]) },
      { key: 'form-pack', label: 'Open order to pack', icon: Package, scope: rowScope, hidden: !viaPage('pack'), href: orderHref },
      { key: 'form-rtd', label: 'Open order to book pickup', icon: Truck, variant: 'accent', scope: rowScope, hidden: !viaPage('ready_to_dispatch'), href: orderHref },
      { key: 'ship', label: 'Open order to ship with tracking', icon: Send, variant: 'accent', scope: rowScope, hidden: !viaPage('ship'), href: orderHref },
      { key: 'reject', label: 'Reject', icon: X, variant: 'danger', scope: rowScope, hidden: !can('reject'), onSelect: () => setRejecting([r]) },
      { key: 'label', label: 'Download label', icon: Tag, hidden: !docs, busy: busy === `label:${r.id}`, onSelect: () => download(r, 'label') },
      { key: 'invoice', label: 'Download invoice', icon: FileText, hidden: !docs, busy: busy === `invoice:${r.id}`, onSelect: () => download(r, 'invoice') },
      { key: 'manifest', label: 'Download manifest', icon: ClipboardList, hidden: noDocs || !r.manifest_id, busy: busy === `manifest:${r.id}`, onSelect: () => download(r, 'manifest') },
    ]
  }

  const orderCell = (r: QueueOrderRow) => (
    <div className="min-w-0">
      <p className="font-medium text-foreground">{r.external_order_id}</p>
      {r.order_id && r.order_number && (
        <Link href={ap(`/admin/orders/${r.order_id}/view`)} className="text-xs text-accent-500 hover:underline">
          #{r.order_number}
        </Link>
      )}
    </div>
  )
  const itemsCell = (r: QueueOrderRow) => (
    <div className="min-w-0 max-w-[280px]">
      <p className="truncate text-foreground" title={r.items ?? ''}>
        {r.items || '-'}
      </p>
      <p className="flex flex-wrap items-center gap-1 text-xs text-foreground-muted">
        {r.units} unit{r.units === 1 ? '' : 's'}
        {r.logistics && r.logistics !== 'marketplace' && <Badge tone="blue">{LOGISTICS_LABEL[r.logistics]}</Badge>}
        {(r.stock_state === 'short' || r.stock_state === 'unmatched' || r.unmatched) && (
          <span title={r.stock_note ?? ''}>
            <Badge tone="red">{r.stock_state === 'short' ? 'Short on stock' : 'SKU not matched'}</Badge>
          </span>
        )}
      </p>
    </div>
  )
  const packetCell = (r: QueueOrderRow) =>
    r.packet_id || r.tracking_number ? (
      <div className="text-xs">
        {r.packet_id && <p className="text-foreground">Packet {r.packet_id}</p>}
        {r.tracking_number && (
          <p className="text-foreground-muted">
            {r.courier ? `${r.courier} ` : ''}
            {r.tracking_url ? (
              <a href={r.tracking_url} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline">
                {r.tracking_number}
              </a>
            ) : (
              r.tracking_number
            )}
          </p>
        )}
        {r.manifest_id && <p className="text-foreground-muted">Manifest {r.manifest_id}</p>}
      </div>
    ) : (
      <span className="text-foreground-muted">-</span>
    )
  const deadline = bucket === 'new' ? { label: 'Accept by', at: (r: QueueOrderRow) => r.accept_by } : bucket === 'to_pack' ? { label: 'Dispatch by', at: (r: QueueOrderRow) => r.dispatch_by } : null

  const cols: DataCol<QueueOrderRow>[] = [
    ...(all ? [{ key: 'channel', label: 'Channel', render: (r: QueueOrderRow) => <Badge tone="amber">{nameOf(r)}</Badge>, sort: (r: QueueOrderRow) => r.channel }] : []),
    { key: 'order', label: 'Order', render: orderCell, sort: r => r.external_order_id },
    { key: 'items', label: 'Items', render: itemsCell, className: 'whitespace-normal' },
    { key: 'total', label: 'Amount', num: true, render: r => money(r.order_total == null ? null : Number(r.order_total), 2), sort: r => Number(r.order_total ?? 0) },
    ...(deadline
      ? [{ key: 'deadline', label: deadline.label, render: (r: QueueOrderRow) => <Countdown at={deadline.at(r)} now={now} />, sort: (r: QueueOrderRow) => deadline.at(r) ?? '9999' }]
      : [{ key: 'packet', label: 'Packet / tracking', render: packetCell, hideBelow: 'lg' as const }]),
    { key: 'status', label: 'Status', render: r => <StatusPill status={r.status} /> },
  ]

  const bulk: BulkAction<QueueOrderRow>[] = []
  const eligible = (list: QueueOrderRow[], a: Action) => list.filter(r => actionsOf(r, channel).includes(a) && !needsForm(r, a))
  if (bucket === 'new') {
    bulk.push({ key: 'accept', label: 'Accept', icon: <Check className="h-3.5 w-3.5" />, scope, onRun: rows => void act('accept', eligible(rows, 'accept')) })
    bulk.push({ key: 'reject', label: 'Reject', icon: <X className="h-3.5 w-3.5" />, danger: true, scope, onRun: rows => setRejecting(eligible(rows, 'reject').length ? eligible(rows, 'reject') : null) })
  } else if (bucket === 'to_pack') {
    if (channel !== 'myntra') bulk.push({ key: 'pack', label: 'Mark packed', icon: <Package className="h-3.5 w-3.5" />, scope, onRun: rows => void act('pack', eligible(rows, 'pack')) })
    bulk.push({ key: 'rtd', label: 'Ready to dispatch', icon: <Truck className="h-3.5 w-3.5" />, scope, onRun: rows => void act('ready_to_dispatch', eligible(rows, 'ready_to_dispatch')) })
  } else if (bucket === 'rtd' && channel !== 'myntra' && !byFile) {
    bulk.push({ key: 'manifest', label: `Create manifest (max ${MANIFEST_MAX})`, icon: <ClipboardList className="h-3.5 w-3.5" />, scope, onRun: rows => manifest(rows.filter(r => !r.manifest_id && r.channel !== 'myntra' && r.channel !== 'amazon')) })
  } else if (bucket === 'shipped' && (all || baseProp)) {
    bulk.push({ key: 'deliver', label: 'Mark delivered', icon: <PackageCheck className="h-3.5 w-3.5" />, scope, onRun: rows => void act('mark_delivered', eligible(rows, 'mark_delivered')) })
  }

  const mobileCard = (r: QueueOrderRow) => (
    <MobileCard>
      <div className="flex items-start justify-between gap-2">
        {orderCell(r)}
        <StatusPill status={r.status} />
      </div>
      <div className="mt-2">{itemsCell(r)}</div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium tabular-nums text-foreground">{money(r.order_total == null ? null : Number(r.order_total), 2)}</span>
        {deadline ? <Countdown at={deadline.at(r)} now={now} /> : packetCell(r)}
      </div>
      <RowActions actions={rowActions(r)} size="sm" className="mt-3 flex-wrap" />
    </MobileCard>
  )

  return (
    <div className="space-y-4">
      <div className="flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label={`${name} order stages`}>
        {BUCKETS.map(b => {
          const active = b.id === bucket
          return (
            <button
              key={b.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setBucket(b.id)}
              className={`control-sm shrink-0 border ${active ? 'border-accent-500 bg-accent-500/10 text-accent-600 dark:text-accent-400' : 'border-border-default text-foreground-muted hover:text-foreground'}`}
            >
              {b.label}
              {counts && <span className="ml-1.5 tabular-nums text-xs opacity-80">{counts[b.id]}</span>}
            </button>
          )
        })}
      </div>

      {byFile && bucket !== 'shipped' && bucket !== 'closed' && (
        <p className="text-xs text-foreground-muted">AJIO has no seller API: do each step on AJIO Seller Central, then record it here.</p>
      )}
      {bucket === 'rtd' && channel === 'flipkart' && (
        <p className="text-xs text-foreground-muted">The Flipkart manifest covers every shipment waiting for handover at your location. Hand the packets and the manifest to Flipkart&apos;s courier.</p>
      )}
      {bucket === 'to_pack' && channel === 'flipkart' && <p className="text-xs text-foreground-muted">Pack first: Flipkart then makes the label and invoice, which can take up to 30 minutes. Download both, then mark ready to dispatch.</p>}

      <DataTable<QueueOrderRow>
        rows={rows}
        cols={cols}
        rowKey={r => r.id}
        loading={loading}
        error={error}
        selectable={canWrite && bulk.length > 0}
        bulkActions={bulk}
        rowActions={rowActions}
        mobileCard={mobileCard}
        noun="orders"
        exportKey={all || channel === 'amazon' ? undefined : `${channel}.orders`}
        toolbar={
          <>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Order, packet or tracking" aria-label="Search orders" className={`${inputCls} pl-9`} />
            </div>
            {!all && channel !== 'amazon' && <ExportButton exportKey={`${channel}.orders`} query={`q=${encodeURIComponent(search)}`} filters={{ buckets: [bucket] }} />}
          </>
        }
        empty={{ title: bucket === 'new' ? `No new ${name} orders` : 'Nothing here', body: bucket !== 'new' ? undefined : all ? 'Orders from every connected marketplace appear here.' : byFile ? 'Import AJIO’s order report under Import reports; new orders appear here.' : `Orders ${name} pushes appear here to accept.` }}
      />

      <RejectDialog
        name={name}
        byFile={byFile}
        orders={rejecting}
        busy={busy?.startsWith('reject:') ?? false}
        onClose={() => setRejecting(null)}
        onReject={async reason => {
          const list = rejecting ?? []
          if (await act('reject', list, reason)) setRejecting(null)
        }}
      />
    </div>
  )
}

function RejectDialog({ name, byFile, orders, busy, onClose, onReject }: { name: string; byFile: boolean; orders: QueueOrderRow[] | null; busy: boolean; onClose: () => void; onReject: (reason: string) => void }) {
  const [preset, setPreset] = useState(REASONS[0])
  const [detail, setDetail] = useState('')
  useEffect(() => {
    if (orders) {
      setPreset(REASONS[0])
      setDetail('')
    }
  }, [orders])
  const reason = preset === 'Other' ? detail.trim() : detail.trim() ? `${preset}: ${detail.trim()}` : preset
  const n = orders?.length ?? 0
  return (
    <Dialog
      open={!!orders}
      onClose={onClose}
      title={n === 1 ? `Reject ${name} order ${orders![0].external_order_id}` : `Reject ${n} ${name} orders`}
      description={`${byFile ? `Cancel on AJIO Seller Central too: this only records it. The order${n === 1 ? ' is' : 's are'} cancelled here` : `${name} cancels the order${n === 1 ? '' : 's'}`} and stock held for ${n === 1 ? 'it' : 'them'} comes back.`}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={`${btnPrimary} bg-red-600 hover:bg-red-700`} disabled={busy || reason.length < 3} onClick={() => onReject(reason)}>
            {busy ? 'Rejecting...' : 'Reject'}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <AdminSelect label="Reason" value={preset} onChange={setPreset} options={REASONS.map(r => ({ value: r, label: r }))} />
        <div>
          <label htmlFor="mp-reject-detail" className="mb-1 block text-xs font-medium text-foreground-muted">
            {preset === 'Other' ? 'Reason (required)' : 'Details (optional)'}
          </label>
          <textarea id="mp-reject-detail" rows={3} maxLength={400} value={detail} onChange={e => setDetail(e.target.value)} className={inputCls} />
        </div>
      </div>
    </Dialog>
  )
}

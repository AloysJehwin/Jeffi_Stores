'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Check, ClipboardList, FileText, Package, PackageCheck, Search, Send, Tag, Truck, X } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import MobileCard from '@/components/admin/MobileCard'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { Badge, api, btnGhost, btnPrimary, inputCls, money } from '@/components/admin/kit/core'
import { DataTable, type BulkAction, type DataCol } from '@/components/admin/kit/data-table'
import { Dialog } from '@/components/admin/kit/dialog'
import { useActionToast } from '@/components/admin/kit/toast'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { ap } from '@/lib/shared/admin-path'
import type { QueueBucket, QueueOrderRow } from '@/lib/marketplace/console'
import type { ChannelCounts, FulfilmentAction } from '@/lib/marketplace/fulfilment-contract'
import type { OrderChannel } from '@/lib/marketplace/types'
import { CHANNEL_NAME, Countdown, LOGISTICS_LABEL, StatusPill, useNow, type QueueChannel } from './queue-shared'
import Ltr from '@/components/ui/Ltr'
import { consoleApiBase } from '@/lib/marketplace/channels'
import { fileNameFrom } from '@jeffi/api-contracts'

// The marketplace orders queue: New (accept by) -> To pack -> Ready to dispatch -> Shipped, plus
// cancelled / returned. Actions go to the marketplace first; labels, invoices and manifests come
// from the marketplace (kept in the store's bucket after the first download). AJIO has no seller API:
// outside mock its steps only record, and it offers no documents or manifests.

const BUCKETS: QueueBucket[] = ['new', 'to_pack', 'rtd', 'shipped', 'closed']
const MANIFEST_MAX = 250
// Sent to the marketplace as written, so the values stay English; the key names the label shown.
const REASONS = {
  'Out of stock': 'outOfStock',
  'Price or listing error': 'priceError',
  'Item damaged': 'damaged',
  'Cannot dispatch in time': 'cannotDispatch',
  Other: 'other',
}
const FIRST_REASON = Object.keys(REASONS)[0]

type Action = FulfilmentAction
type Doc = 'label' | 'invoice' | 'manifest'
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
  actions,
}: {
  channel: QueueChannel
  /** API base; defaults to the channel's own console, or the cross-channel one for 'all'. */
  base?: string
  onLoaded?: (data: QueueConsoleData) => void
  /** Extra buttons at the right end of the toolbar, after search and export. */
  actions?: ReactNode
}) {
  const t = useTranslations('admin.marketing')
  const all = channel === 'all'
  const name = all ? t('marketplace.queue.anyChannel') : CHANNEL_NAME[channel]
  const base = baseProp ?? (all ? '/api/admin/orders/marketplace' : consoleApiBase(channel))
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
    const timer = setTimeout(() => setSearch(q.trim()), 300)
    return () => clearTimeout(timer)
  }, [q])

  // Only the latest load lands: a slow answer for an older bucket or search is dropped.
  const seq = useRef(0)
  const load = useCallback(async (quiet = false) => {
    const n = ++seq.current
    const params = new URLSearchParams({ view: 'orders', bucket })
    if (search) params.set('q', search)
    if (all || baseProp) params.set('channel', channel)
    const r = await api<QueueConsoleData>(`${base}/console?${params}`)
    if (n !== seq.current) return
    setLoading(false)
    if (!r.ok) return quiet ? undefined : setError(r.data.error || t('marketplace.queue.loadFailed'))
    setError(null)
    setRows(r.data.orders)
    setCounts(r.data.counts)
    setModes(r.data.modes)
    onLoaded?.(r.data)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, bucket, search, channel, all, baseProp, t])
  useEffect(() => {
    setLoading(true)
    load()
  }, [load])
  useLiveRefresh(() => void load(true).catch(() => {}))

  async function act(action: Action, list: QueueOrderRow[], reason?: string): Promise<boolean> {
    if (!list.length) return false
    setBusy(`${action}:${list.length === 1 ? list[0].id : 'bulk'}`)
    const r = await api<ActionResponse>(`${base}/orders/action`, { method: 'POST', json: { action, ids: list.map(o => o.id), reason } })
    setBusy(null)
    const failed = r.data.results?.filter(x => !x.ok) ?? []
    const done = r.data.done ?? (r.data.results ? r.data.results.length - failed.length : list.length)
    // i18n-keys: admin.marketing.marketplace.queue.done.*
    const said = `marketplace.queue.done.${action}`
    if (!r.ok) toast.error(r.data.error || t('marketplace.common.requestFailed'))
    else if (failed.length) toast.warning(t(`${said}.partial`, { done, failed: failed.length, error: failed[0].error ?? t('marketplace.queue.unknownError') }))
    else toast.success(list.length === 1 ? t(`${said}.order`, { id: list[0].external_order_id }) : t(`${said}.orders`, { count: done }))
    await load()
    return r.ok
  }

  async function manifest(list: QueueOrderRow[]) {
    if (list.length > MANIFEST_MAX) return toast.error(t('marketplace.queue.manifestMax', { max: MANIFEST_MAX, selected: list.length }))
    setBusy('manifest')
    const r = await api<{ manifestId?: string; packets?: number }>(`${base}/manifest`, { method: 'POST', json: { ids: list.map(o => o.id) } })
    setBusy(null)
    if (r.ok) toast.success(t('marketplace.queue.manifestCreated', { id: String(r.data.manifestId), count: r.data.packets ?? 0 }))
    else toast.error(r.data.error || t('marketplace.queue.manifestFailed'))
    await load()
  }

  async function download(row: QueueOrderRow, kind: Doc) {
    setBusy(`${kind}:${row.id}`)
    try {
      const res = await fetch(`${base}/orders/${row.id}/document?kind=${kind}`, { credentials: 'include', headers: { 'x-requested-with': 'fetch' } })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        // i18n-keys: admin.marketing.marketplace.queue.docFailed.*
        return toast.error(data.error || t(`marketplace.queue.docFailed.${kind}`))
      }
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = fileNameFrom(res, `${kind}.pdf`)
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
      { key: 'accept', label: t('marketplace.queue.actions.accept'), icon: Check, variant: 'accent', scope: rowScope, hidden: !direct('accept'), busy: busy === `accept:${r.id}`, onSelect: () => void act('accept', [r]) },
      { key: 'pack', label: t('marketplace.queue.actions.pack'), icon: Package, scope: rowScope, hidden: !direct('pack'), busy: busy === `pack:${r.id}`, onSelect: () => void act('pack', [r]) },
      { key: 'rtd', label: t('marketplace.queue.actions.readyToDispatch'), icon: Truck, variant: 'accent', scope: rowScope, hidden: !direct('ready_to_dispatch'), busy: busy === `ready_to_dispatch:${r.id}`, onSelect: () => void act('ready_to_dispatch', [r]) },
      { key: 'deliver', label: t('marketplace.queue.actions.deliver'), icon: PackageCheck, scope: rowScope, hidden: !direct('mark_delivered'), busy: busy === `mark_delivered:${r.id}`, onSelect: () => void act('mark_delivered', [r]) },
      { key: 'form-pack', label: t('marketplace.queue.actions.openToPack'), icon: Package, scope: rowScope, hidden: !viaPage('pack'), href: orderHref },
      { key: 'form-rtd', label: t('marketplace.queue.actions.openToPickup'), icon: Truck, variant: 'accent', scope: rowScope, hidden: !viaPage('ready_to_dispatch'), href: orderHref },
      { key: 'ship', label: t('marketplace.queue.actions.openToShip'), icon: Send, variant: 'accent', scope: rowScope, hidden: !viaPage('ship'), href: orderHref },
      { key: 'reject', label: t('marketplace.queue.actions.reject'), icon: X, variant: 'danger', scope: rowScope, hidden: !can('reject'), onSelect: () => setRejecting([r]) },
      { key: 'label', label: t('marketplace.queue.actions.label'), icon: Tag, hidden: !docs, busy: busy === `label:${r.id}`, onSelect: () => download(r, 'label') },
      { key: 'invoice', label: t('marketplace.queue.actions.invoice'), icon: FileText, hidden: !docs, busy: busy === `invoice:${r.id}`, onSelect: () => download(r, 'invoice') },
      { key: 'manifest', label: t('marketplace.queue.actions.manifest'), icon: ClipboardList, hidden: noDocs || !r.manifest_id, busy: busy === `manifest:${r.id}`, onSelect: () => download(r, 'manifest') },
    ]
  }

  const orderCell = (r: QueueOrderRow) => (
    <div className="min-w-0">
      <p className="font-medium text-foreground">{r.external_order_id}</p>
      {r.order_id && r.order_number && (
        <Link href={ap(`/admin/orders/${r.order_id}/view`)} className="text-xs text-accent-500 hover:underline">
          <Ltr>#{r.order_number}</Ltr>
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
        {t('marketplace.queue.units', { count: r.units ?? 0 })}
        {/* i18n-keys: admin.marketing.marketplace.logistics.* */}
        {r.logistics && r.logistics !== 'marketplace' && <Badge tone="blue">{t.has(`marketplace.logistics.${r.logistics}`) ? t(`marketplace.logistics.${r.logistics}`) : LOGISTICS_LABEL[r.logistics]}</Badge>}
        {(r.stock_state === 'short' || r.stock_state === 'unmatched' || r.unmatched) && (
          <span title={r.stock_note ?? ''}>
            <Badge tone="red">{r.stock_state === 'short' ? t('marketplace.queue.shortStock') : t('marketplace.queue.unmatched')}</Badge>
          </span>
        )}
      </p>
    </div>
  )
  const packetCell = (r: QueueOrderRow) =>
    r.packet_id || r.tracking_number ? (
      <div className="text-xs">
        {r.packet_id && <p className="text-foreground">{t('marketplace.queue.packet', { id: r.packet_id })}</p>}
        {r.tracking_number && (
          <p className="text-foreground-muted">
            {r.courier ? `${r.courier} ` : ''}
            {r.tracking_url ? (
              <a href={r.tracking_url} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline">
                <Ltr>{r.tracking_number}</Ltr>
              </a>
            ) : (
              r.tracking_number
            )}
          </p>
        )}
        {r.manifest_id && <p className="text-foreground-muted">{t('marketplace.queue.manifest', { id: r.manifest_id })}</p>}
      </div>
    ) : (
      <span className="text-foreground-muted">-</span>
    )
  const deadline =
    bucket === 'new'
      ? { label: t('marketplace.queue.cols.acceptBy'), at: (r: QueueOrderRow) => r.accept_by }
      : bucket === 'to_pack'
        ? { label: t('marketplace.queue.cols.dispatchBy'), at: (r: QueueOrderRow) => r.dispatch_by }
        : null

  const cols: DataCol<QueueOrderRow>[] = [
    ...(all ? [{ key: 'channel', label: t('marketplace.queue.cols.channel'), render: (r: QueueOrderRow) => <Badge tone="amber">{nameOf(r)}</Badge>, sort: (r: QueueOrderRow) => r.channel }] : []),
    { key: 'order', label: t('marketplace.columns.order'), render: orderCell, sort: r => r.external_order_id },
    { key: 'items', label: t('marketplace.queue.cols.items'), render: itemsCell, className: 'whitespace-normal' },
    { key: 'total', label: t('marketplace.queue.cols.amount'), num: true, render: r => money(r.order_total == null ? null : Number(r.order_total), 2), sort: r => Number(r.order_total ?? 0) },
    ...(deadline
      ? [{ key: 'deadline', label: deadline.label, render: (r: QueueOrderRow) => <Countdown at={deadline.at(r)} now={now} />, sort: (r: QueueOrderRow) => deadline.at(r) ?? '9999' }]
      : [{ key: 'packet', label: t('marketplace.queue.cols.packet'), render: packetCell, hideBelow: 'lg' as const }]),
    { key: 'status', label: t('marketplace.columns.status'), render: r => <StatusPill status={r.status} /> },
  ]

  const bulk: BulkAction<QueueOrderRow>[] = []
  const eligible = (list: QueueOrderRow[], a: Action) => list.filter(r => actionsOf(r, channel).includes(a) && !needsForm(r, a))
  if (bucket === 'new') {
    bulk.push({ key: 'accept', label: t('marketplace.queue.actions.accept'), icon: <Check className="h-3.5 w-3.5" />, scope, onRun: rows => void act('accept', eligible(rows, 'accept')) })
    bulk.push({ key: 'reject', label: t('marketplace.queue.actions.reject'), icon: <X className="h-3.5 w-3.5" />, danger: true, scope, onRun: rows => setRejecting(eligible(rows, 'reject').length ? eligible(rows, 'reject') : null) })
  } else if (bucket === 'to_pack') {
    if (channel !== 'myntra') bulk.push({ key: 'pack', label: t('marketplace.queue.actions.pack'), icon: <Package className="h-3.5 w-3.5" />, scope, onRun: rows => void act('pack', eligible(rows, 'pack')) })
    bulk.push({ key: 'rtd', label: t('marketplace.queue.actions.readyToDispatch'), icon: <Truck className="h-3.5 w-3.5" />, scope, onRun: rows => void act('ready_to_dispatch', eligible(rows, 'ready_to_dispatch')) })
  } else if (bucket === 'rtd' && channel !== 'myntra' && !byFile) {
    bulk.push({ key: 'manifest', label: t('marketplace.queue.actions.createManifest', { max: MANIFEST_MAX }), icon: <ClipboardList className="h-3.5 w-3.5" />, scope, onRun: rows => manifest(rows.filter(r => !r.manifest_id && r.channel !== 'myntra' && r.channel !== 'amazon')) })
  } else if (bucket === 'shipped' && (all || baseProp)) {
    bulk.push({ key: 'deliver', label: t('marketplace.queue.actions.deliver'), icon: <PackageCheck className="h-3.5 w-3.5" />, scope, onRun: rows => void act('mark_delivered', eligible(rows, 'mark_delivered')) })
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
      {/* Stage tabs on the left, search, export and extra actions on the right: one line that wraps on narrow screens. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 gap-1 overflow-x-auto max-md:py-1.5" role="tablist" aria-label={t('marketplace.queue.stages', { channel: name })}>
          {BUCKETS.map(id => {
            const active = id === bucket
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setBucket(id)}
                className={`control-sm shrink-0 border max-md:relative max-md:hit-44 ${active ? 'border-accent-500 bg-accent-500/10 text-accent-600 dark:text-accent-400' : 'border-border-default text-foreground-muted hover:text-foreground'}`}
              >
                {/* i18n-keys: admin.marketing.marketplace.queue.buckets.* */}
                {t(`marketplace.queue.buckets.${id}`)}
                {counts && <span className="ms-1.5 tabular-nums text-xs opacity-80">{counts[id]}</span>}
              </button>
            )
          })}
        </div>
        <div className="ms-auto flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={t('marketplace.queue.searchPlaceholder')} aria-label={t('marketplace.queue.searchLabel')} className={`${inputCls} ps-9`} />
          </div>
          {!all && channel !== 'amazon' && <ExportButton exportKey={`${channel}.orders`} query={`q=${encodeURIComponent(search)}`} filters={{ buckets: [bucket] }} />}
          {actions}
        </div>
      </div>

      {byFile && bucket !== 'shipped' && bucket !== 'closed' && (
        <p className="text-xs text-foreground-muted">{t('marketplace.queue.ajioByFile')}</p>
      )}
      {bucket === 'rtd' && channel === 'flipkart' && (
        <p className="text-xs text-foreground-muted">{t('marketplace.queue.flipkartManifest')}</p>
      )}
      {bucket === 'to_pack' && channel === 'flipkart' && <p className="text-xs text-foreground-muted">{t('marketplace.queue.flipkartPack')}</p>}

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
        noun={t('marketplace.queue.noun')}
        exportKey={all || channel === 'amazon' ? undefined : `${channel}.orders`}
        empty={{
          title: bucket === 'new' ? t('marketplace.queue.emptyNew', { channel: name }) : t('marketplace.queue.emptyOther'),
          body: bucket !== 'new' ? undefined : all ? t('marketplace.queue.emptyAll') : byFile ? t('marketplace.queue.emptyFile') : t('marketplace.queue.emptyPush', { channel: name }),
        }}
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
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const [preset, setPreset] = useState(FIRST_REASON)
  const [detail, setDetail] = useState('')
  useEffect(() => {
    if (orders) {
      setPreset(FIRST_REASON)
      setDetail('')
    }
  }, [orders])
  const reason = preset === 'Other' ? detail.trim() : detail.trim() ? `${preset}: ${detail.trim()}` : preset
  const n = orders?.length ?? 0
  return (
    <Dialog
      open={!!orders}
      onClose={onClose}
      title={n === 1 ? t('marketplace.queue.reject.titleOne', { channel: name, id: orders![0].external_order_id }) : t('marketplace.queue.reject.titleMany', { channel: name, count: n })}
      description={byFile ? t('marketplace.queue.reject.byFile', { count: n }) : t('marketplace.queue.reject.pushed', { channel: name, count: n })}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            {tc('actions.cancel')}
          </button>
          <button type="button" className={`${btnPrimary} bg-red-600 hover:bg-red-700`} disabled={busy || reason.length < 3} onClick={() => onReject(reason)}>
            {busy ? t('marketplace.queue.reject.rejecting') : t('marketplace.queue.actions.reject')}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        {/* i18n-keys: admin.marketing.marketplace.queue.reasons.* */}
        <AdminSelect label={t('marketplace.queue.reject.reason')} value={preset} onChange={setPreset} options={Object.entries(REASONS).map(([value, key]) => ({ value, label: t(`marketplace.queue.reasons.${key}`) }))} />
        <div>
          <label htmlFor="mp-reject-detail" className="mb-1 block text-xs font-medium text-foreground-muted">
            {preset === 'Other' ? t('marketplace.queue.reject.reasonRequired') : t('marketplace.queue.reject.details')}
          </label>
          <textarea id="mp-reject-detail" rows={3} maxLength={400} value={detail} onChange={e => setDetail(e.target.value)} className={inputCls} />
        </div>
      </div>
    </Dialog>
  )
}

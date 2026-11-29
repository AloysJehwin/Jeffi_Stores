'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, Check, ClipboardList, ExternalLink, FileText, Package, PackageCheck, PackageX, Send, Tag, Truck, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import RowActions, { type RowAction } from '@/components/admin/RowActions'
import { Badge, Card, Field, Fields, StatusBadge } from '@/components/admin/kit'
import { api, when } from '@/components/admin/kit/core'
import { ErrorState } from '@/components/admin/kit/states'
import { useActionToast } from '@/components/admin/kit/toast'
import { Countdown, LOGISTICS_LABEL, MARKET_STATUS, RETURN_STATUS, useNow } from '@/components/admin/marketplace/queue-shared'
import { usePrompt } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { CHANNEL_LABEL } from '@/lib/marketplace/types'
import type { ActionRequest, ActionResponse, ActionSpec, DocumentKind, FulfilmentAction, MarketplaceOrderDetail } from '@/lib/marketplace/fulfilment-contract'
import { STOCK_STATE } from '../../_components/status-maps'
import MarketplaceActionDialog from './MarketplaceActionDialogs'

// The marketplace fulfilment card on an order page: status, deadlines, documents, shipment, returns and the
// actions the API says are valid now. Replaces the storefront controls for Amazon, Flipkart, Myntra and AJIO orders.

const ICON: Record<FulfilmentAction, LucideIcon> = { accept: Check, reject: X, pack: Package, ready_to_dispatch: Truck, ship: Send, mark_delivered: PackageCheck }
const MODE_TONE = { live: 'green', sandbox: 'amber', mock: 'blue' } as const
const DOC_ICON: Record<DocumentKind, LucideIcon> = { label: Tag, invoice: FileText, manifest: ClipboardList }
const DOC_LABEL: Record<DocumentKind, string> = { label: 'Label', invoice: 'Invoice', manifest: 'Manifest' }
const OPEN_RETURNS = ['initiated', 'in_transit', 'received']
// Return QC calls exist for these channels only (the existing /api/admin/{channel}/returns/action).
const RETURN_QC = ['flipkart', 'myntra', 'ajio']
const pillBtn = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary disabled:opacity-50 disabled:pointer-events-none'

export default function MarketplaceFulfilmentCard({ orderId, canWrite: canWriteChannel }: { orderId: string; canWrite: boolean }) {
  // The action routes need orders:write as well as the channel's write scope.
  const canWrite = useCanWrite('orders') && canWriteChannel
  const router = useRouter()
  const toast = useActionToast()
  const prompt = usePrompt()
  const now = useNow()
  const [d, setD] = useState<MarketplaceOrderDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [dialog, setDialog] = useState<ActionSpec | null>(null)

  const load = useCallback(async () => {
    const r = await api<MarketplaceOrderDetail>(`/api/admin/orders/${orderId}/marketplace`)
    if (!r.ok) return setError(r.data.error || 'Could not load the marketplace details')
    setError(null)
    setD(r.data)
  }, [orderId])
  useEffect(() => {
    load()
  }, [load])

  const refreshed = async (message: string, ok = true) => {
    ok ? toast.success(message) : toast.error(message)
    await load()
    router.refresh()
  }

  if (error && !d) return <ErrorState bare title="Marketplace details unavailable" body={error} />
  if (!d) return <p className="text-sm text-foreground-muted">Loading marketplace details...</p>

  const name = CHANNEL_LABEL[d.channel]
  const scope = `${d.channel}_orders:write`

  async function run(spec: ActionSpec) {
    if (spec.needs.length) return setDialog(spec)
    setBusy(spec.action)
    const body: ActionRequest = { action: spec.action, ...(spec.manualOnly ? { manual: true } : {}) }
    const r = await api<ActionResponse>(`/api/admin/orders/${orderId}/marketplace/action`, { method: 'POST', json: body })
    setBusy(null)
    const data = r.data as ActionResponse
    if (!r.ok || 'error' in data) return refreshed(('error' in data && data.error) || `${spec.label} failed`, false)
    await refreshed(data.message || `${spec.label} done.`)
  }

  const actionLabel = (s: ActionSpec) => (s.manualOnly ? `Record ${s.label.toLowerCase()} (done on portal)` : s.label)
  const actions: RowAction[] = d.actions.map(s => ({
    key: s.action,
    label: actionLabel(s),
    icon: ICON[s.action],
    variant: s.action === 'reject' ? 'danger' : s.action === 'accept' || s.action === 'ship' || s.action === 'ready_to_dispatch' ? 'accent' : 'default',
    scope,
    busy: busy === s.action,
    confirm: !s.needs.length && s.manualOnly ? { title: actionLabel(s), message: `Record this step as done on ${name}'s seller portal? Nothing is sent to ${name}.`, confirmLabel: 'Record' } : undefined,
    onSelect: () => run(s),
  }))

  async function download(kind: DocumentKind) {
    setBusy(`doc:${kind}`)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/marketplace/document?kind=${kind}`, { credentials: 'include', headers: { 'x-requested-with': 'fetch' } })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        return toast.error(data.error || `Could not get the ${kind}`)
      }
      const url = URL.createObjectURL(await res.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `${name}-${kind}-${d!.externalOrderId}.pdf`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } finally {
      setBusy(null)
    }
  }

  async function returnAction(id: string, action: 'qc_pass' | 'qc_fail') {
    const note = await prompt({
      title: action === 'qc_pass' ? 'Received and QC ok' : 'QC failed',
      message: action === 'qc_pass' ? 'The item is back and sellable; its stock is restored. Add a note (optional).' : 'Stock is not restored. Say what was wrong (optional).',
      placeholder: 'Note',
      confirmLabel: action === 'qc_pass' ? 'Mark QC ok' : 'Mark QC failed',
    })
    if (note === null) return
    setBusy(`${action}:${id}`)
    const r = await api<{ message?: string }>(`/api/admin/${d!.channel}/returns/action`, { method: 'POST', json: { id, action, note: note.trim() || undefined } })
    setBusy(null)
    await refreshed(r.ok ? r.data.message || 'Return updated.' : r.data.error || 'Could not update the return', r.ok)
  }

  const s = d.shipment
  const deadlines = d.status === 'created' ? 'accept' : d.status === 'accepted' || d.status === 'packed' ? 'dispatch' : null
  const stock = STOCK_STATE[d.stockState]

  return (
    <>
      <Card
        title={`Fulfilled on ${name}`}
        hint={d.mode === 'live' ? undefined : `${d.mode === 'mock' ? 'Mock mode' : 'Sandbox'}: nothing here reaches the real ${name}.`}
        action={canWrite && actions.length > 0 ? <RowActions actions={actions} size="md" /> : undefined}
      >
        <div className="space-y-5">
          {d.buyerCancelRequested && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/40 px-4 py-3 text-sm text-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <p>The buyer asked {name} to cancel this order. Hold off packing or shipping until {name} confirms or declines.</p>
            </div>
          )}

          <Fields cols={3}>
            <Field label="Channel" value={name} />
            <Field label="Order id" value={d.externalOrderId} mono copy={d.externalOrderId} />
            <Field label="Status" value={<StatusBadge status={d.status} map={MARKET_STATUS} title={d.rawStatus ? `${name} says: ${d.rawStatus}` : undefined} />} />
            <Field label="Logistics" value={<Badge tone={d.logistics === 'marketplace' ? 'muted' : 'blue'}>{LOGISTICS_LABEL[d.logistics]}</Badge>} />
            <Field label="Mode" value={<Badge tone={MODE_TONE[d.mode]}>{d.mode}</Badge>} />
            <Field label="Placed" value={when(d.placedAt)} />
            <Field label="Accept by" value={d.status === 'created' ? <Countdown at={d.acceptBy} now={now} /> : when(d.acceptBy)} />
            <Field label="Dispatch by" value={deadlines === 'dispatch' ? <Countdown at={d.dispatchBy} now={now} /> : when(d.dispatchBy)} />
            <Field label="Stock" value={<Badge tone={stock?.tone ?? 'muted'}>{stock?.label ?? String(d.stockState)}</Badge>} hint={d.stockNote} />
          </Fields>

          {d.actions.some(a => a.hint) && (
            <ul className="space-y-0.5 text-xs text-foreground-muted">
              {d.actions
                .filter(a => a.hint)
                .map(a => (
                  <li key={a.action}>
                    <span className="font-medium text-foreground">{actionLabel(a)}:</span> {a.hint}
                  </li>
                ))}
            </ul>
          )}

          <section aria-label="Documents">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">Documents</h3>
            <div className="flex flex-wrap gap-2">
              {d.documents.map(doc => {
                const Icon = DOC_ICON[doc.kind]
                return (
                  <button key={doc.kind} type="button" className={pillBtn} disabled={!doc.available || busy === `doc:${doc.kind}`} title={doc.available ? undefined : doc.hint || 'Not available yet'} onClick={() => download(doc.kind)}>
                    <Icon className="h-4 w-4" /> {DOC_LABEL[doc.kind]}
                  </button>
                )
              })}
              {d.documents.length === 0 && <p className="text-sm text-foreground-muted">No documents for this order.</p>}
            </div>
            {d.documents.some(x => !x.available && x.hint) && <p className="mt-1.5 text-xs text-foreground-muted">{d.documents.filter(x => !x.available && x.hint).map(x => `${DOC_LABEL[x.kind]}: ${x.hint}`).join(' ')}</p>}
          </section>

          <section aria-label="Shipment">
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">Shipment</h3>
            {s ? (
              <Fields cols={3}>
                <Field label="Tracking number" mono copy={s.trackingNumber ?? undefined} value={s.trackingUrl && s.trackingNumber ? <a href={s.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-accent-500 hover:underline">{s.trackingNumber}</a> : s.trackingNumber} />
                <Field label="Courier" value={s.courier} />
                <Field label="Packet" value={s.packetId} mono />
                <Field label="Manifest" value={s.manifestId} mono />
                <Field label="Pickup" value={s.pickupAt ? when(s.pickupAt) : null} />
                <Field label="Dispatched" value={s.dispatchedAt ? when(s.dispatchedAt) : null} />
                <Field label="Delivered" value={s.deliveredAt ? when(s.deliveredAt) : null} />
              </Fields>
            ) : (
              <p className="text-sm text-foreground-muted">No shipment yet. It appears once the order is packed or shipped.</p>
            )}
          </section>

          {d.returns.length > 0 && (
            <section aria-label="Returns">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">Returns</h3>
              <ul className="divide-y divide-border-default rounded-lg border border-border-default">
                {d.returns.map(r => {
                  const st = RETURN_STATUS[r.status]
                  const qc: RowAction[] = [
                    { key: 'pass', label: 'Received / QC ok', icon: PackageCheck, variant: 'accent', scope, hidden: !OPEN_RETURNS.includes(r.status), busy: busy === `qc_pass:${r.id}`, onSelect: () => returnAction(r.id, 'qc_pass') },
                    { key: 'fail', label: 'QC failed', icon: PackageX, variant: 'danger', scope, hidden: !OPEN_RETURNS.includes(r.status), busy: busy === `qc_fail:${r.id}`, onSelect: () => returnAction(r.id, 'qc_fail') },
                  ]
                  return (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-mono text-xs text-foreground">{r.externalReturnId}</p>
                        <p className="text-xs text-foreground-muted">
                          {[r.type, r.reason, r.refundAmount ? `Refund Rs. ${r.refundAmount}` : null, r.restocked ? 'Restocked' : null].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={st?.tone ?? 'muted'}>{st?.label ?? r.status.replace(/_/g, ' ')}</Badge>
                        {canWrite && RETURN_QC.includes(d.channel) && <RowActions actions={qc} size="sm" />}
                      </div>
                    </li>
                  )
                })}
              </ul>
              {!RETURN_QC.includes(d.channel) && <p className="mt-1.5 text-xs text-foreground-muted">Handle {name} returns and refunds on its seller portal.</p>}
            </section>
          )}

          {d.recentEvents.length > 0 && (
            <section aria-label="Recent events">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-foreground-muted">Recent events</h3>
              <ul className="space-y-1 text-xs">
                {d.recentEvents.map((e, i) => (
                  <li key={`${e.receivedAt}-${i}`} className="flex flex-wrap items-baseline gap-x-2 text-foreground-muted">
                    <span className="tabular-nums">{when(e.receivedAt)}</span>
                    <span className="text-foreground">{[e.type, e.status].filter(Boolean).join(' · ') || 'Event'}</span>
                    {e.lastError && <span className="text-red-600 dark:text-red-400">{e.lastError}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {d.portalUrl && (
            <a href={d.portalUrl} target="_blank" rel="noopener noreferrer" className={`${pillBtn} w-fit`}>
              <ExternalLink className="h-4 w-4" /> Open on {name} seller portal
            </a>
          )}
        </div>
      </Card>

      <MarketplaceActionDialog
        orderId={orderId}
        channelName={name}
        spec={dialog}
        onClose={() => setDialog(null)}
        onDone={async message => {
          setDialog(null)
          await refreshed(message)
        }}
      />
    </>
  )
}

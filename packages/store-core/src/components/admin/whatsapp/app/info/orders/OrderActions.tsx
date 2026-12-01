'use client'

import { useCallback, useEffect, useState } from 'react'
import { useActionToast } from '@/components/admin/kit/toast'
import { inr } from '@/components/admin/support/ops-api'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import type { OpsContext } from '@/lib/support/inbox-types'
import type { OrderActionInfo } from '@/lib/whatsapp/orders'
import type { SupportSession } from '@/lib/support/types'
import { fillComposer } from '../../composer-bridge'
import { chatPath, wa } from '../../thread/api'
import { call, type CallResult } from './call'
import { ActBtn, inputCls, Note, Panel } from './ui'

type Key = 'cancel' | 'cancel_review' | 'address' | 'variant' | 'charge' | 'unavailable' | 'refund' | 'return' | 'rvp' | 'ship' | 'track'
interface Variant {
  id: string
  name: string
  parent_variant_name?: string
  effectivePrice: number
  kind: 'variant' | 'sub'
}

const A = '/api/admin/orders'
const BEFORE_SHIPPING = ['pending', 'confirmed', 'processing']

/** Ordered actions that make sense for this order's status; the viewer's scopes narrow them further. */
export function actionsFor(o: Pick<OrderActionInfo, 'status' | 'paymentStatus' | 'awb' | 'source' | 'addressRequest' | 'returnRequest'>, can: { orders: boolean; financial: boolean }): Array<{ key: Key; label: string }> {
  const out: Array<{ key: Key; label: string }> = []
  if (can.orders) {
    if (['pending', 'confirmed'].includes(o.status)) out.push({ key: 'cancel', label: 'Cancel order' })
    if (o.status === 'cancel_requested') out.push({ key: 'cancel_review', label: 'Cancellation request' })
    if (o.addressRequest) out.push({ key: 'address', label: 'Address change request' })
    if (o.status === 'confirmed' && !o.awb) out.push({ key: 'variant', label: 'Change a variant' })
    if (BEFORE_SHIPPING.includes(o.status)) out.push({ key: 'unavailable', label: 'Ask about an unavailable item' })
    if (o.returnRequest && ['return_requested', 'return_approved'].includes(o.status)) out.push({ key: 'return', label: 'Return request' })
    if (o.returnRequest && o.status === 'return_approved' && !o.returnRequest.rvpAwb) out.push({ key: 'rvp', label: 'Book return pickup' })
    if (['confirmed', 'processing'].includes(o.status) && !o.awb && o.source !== 'offline') out.push({ key: 'ship', label: 'Create shipment' })
  }
  if (can.financial && can.orders && ['cancelled', 'returned'].includes(o.status) && o.paymentStatus === 'paid') out.push({ key: 'refund', label: 'Refund' })
  if (can.financial && can.orders && o.awb) out.push({ key: 'charge', label: 'Delivery charge' })
  if (o.awb || o.returnRequest?.rvpAwb) out.push({ key: 'track', label: 'Track shipment' })
  return out
}

/** Pick one of the customer's orders and act on it. Each action opens an inline form with its own confirm. */
export default function OrderActions({ chat, ctx, reload }: { chat: SupportSession; ctx: OpsContext | null; reload: () => void }) {
  const toast = useActionToast()
  const canOrders = useCanWrite('orders')
  const canFinancial = useCanWrite('financial')
  const [orderId, setOrderId] = useState('')
  const [info, setInfo] = useState<OrderActionInfo | null>(null)
  const [open, setOpen] = useState<Key | null>(null)
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')
  const [itemId, setItemId] = useState('')
  const [variants, setVariants] = useState<Variant[] | null>(null)
  const [variantId, setVariantId] = useState('')
  const [settle, setSettle] = useState(true)
  const [weight, setWeight] = useState('')
  const [amount, setAmount] = useState('')
  const [tracking, setTracking] = useState<any>(null)
  const [tell, setTell] = useState<string | null>(null)

  const orders = ctx?.orders ?? []
  const loadInfo = useCallback(async (id: string) => {
    if (!id) return setInfo(null)
    const r = await wa.api<{ order: OrderActionInfo }>(chatPath(chat.id, `sell/order?orderId=${id}`))
    if (r.ok) setInfo(r.data.order)
    else toast.error(r.error ?? 'Could not load that order')
  }, [chat.id, toast])

  useEffect(() => {
    setOrderId('')
    setInfo(null)
    setOpen(null)
    setTell(null)
  }, [chat.id])

  const pick = (id: string) => {
    setOrderId(id)
    setOpen(null)
    setTell(null)
    setTracking(null)
    loadInfo(id)
  }
  const choose = (k: Key) => {
    setOpen(o => (o === k ? null : k))
    setText('')
    setItemId(info?.items[0]?.id ?? '')
    setVariants(null)
    setVariantId('')
    setSettle(true)
    setWeight('')
    setAmount('')
  }

  /** Run one endpoint call; on success refresh and offer the "tell the customer" text. */
  const run = async (req: () => Promise<CallResult>, ok: string, message?: (data: any) => string | null) => {
    setBusy(true)
    const r = await req()
    setBusy(false)
    if (!r.ok) return toast.error(r.error ?? 'That did not work')
    toast.success(ok)
    setOpen(null)
    setTell(message ? message(r.data) : null)
    reload()
    loadInfo(orderId)
  }

  const tellCustomer = () => {
    if (!tell) return
    if (fillComposer(chat.id, tell)) setTell(null)
    else toast.info('Open this chat’s message box first')
  }

  const loadVariants = async (id: string) => {
    setItemId(id)
    setVariants(null)
    setVariantId('')
    const it = info?.items.find(i => i.id === id)
    if (!it?.productId) return
    const r = await call<{ variants: any[]; subVariants: any[] }>(`${A}/${orderId}/variant-change?productId=${it.productId}`)
    if (!r.ok) return toast.error(r.error ?? 'Could not load the variants')
    setVariants([
      ...(r.data.variants ?? []).map((v: any) => ({ id: v.id, name: v.name, effectivePrice: Number(v.effectivePrice), kind: 'variant' as const })),
      ...(r.data.subVariants ?? []).map((v: any) => ({ id: v.id, name: `${v.parent_variant_name} / ${v.name}`, effectivePrice: Number(v.effectivePrice), kind: 'sub' as const })),
    ])
  }

  const o = info
  const n = o ? `#${o.number}` : ''
  const actions = o ? actionsFor(o, { orders: canOrders, financial: canFinancial }) : []
  const needReason = text.trim().length < 3
  const reasonField = (label: string) => <input value={text} onChange={e => setText(e.target.value)} maxLength={300} aria-label={label} placeholder={label} className={inputCls} />
  const itemSelect = (onChange: (id: string) => void) => (
    <select value={itemId} onChange={e => onChange(e.target.value)} aria-label="Item" className={inputCls}>
      <option value="">Pick an item</option>
      {o?.items.map(i => <option key={i.id} value={i.id}>{i.name}{i.variantName ? ` (${i.variantName})` : ''} × {i.qty}</option>)}
    </select>
  )

  return (
    <div className="space-y-2">
      {!orders.length ? (
        <Note>{ctx ? 'This customer has no orders yet.' : 'Loading…'}</Note>
      ) : (
        <select value={orderId} onChange={e => pick(e.target.value)} aria-label="Order" className={inputCls}>
          <option value="">Pick an order</option>
          {orders.map(x => <option key={x.id} value={x.id}>#{x.number} · {x.status}{x.paymentStatus ? ` · ${x.paymentStatus}` : ''} · {inr(x.total)}</option>)}
        </select>
      )}

      {o && !actions.length && <Note>Nothing to do on this order from here.</Note>}
      {o && actions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {actions.map(a => (
            <button key={a.key} type="button" aria-pressed={open === a.key} onClick={() => choose(a.key)} className={`h-7 whitespace-nowrap rounded-full border px-3 text-xs font-medium ${open === a.key ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}>
              {a.label}
            </button>
          ))}
        </div>
      )}

      {o && open === 'cancel' && (
        <Panel title={`Cancel order ${n}?`}>
          <Note>{o.source === 'offline' ? 'Cancels the invoice, puts the stock back and voids its payment link.' : 'Cancels the order. Stock is put back; a paid order then goes to Refund.'}</Note>
          <ActBtn tone="danger" busy={busy} onClick={() => run(() => (o.source === 'offline' ? call(`${A}/${o.id}/cancel`, 'POST') : call(`/api/orders/${o.id}`, 'PATCH', { status: 'cancelled' })), 'Order cancelled', () => `Hi, your order ${n} has been cancelled.${o.paymentStatus === 'paid' ? ' We will refund the amount you paid shortly.' : ''}`)}>Confirm cancel</ActBtn>
        </Panel>
      )}

      {o && open === 'cancel_review' && (
        <Panel title={`The customer asked to cancel ${n}`}>
          {reasonField('Reason (needed to reject)')}
          <div className="flex flex-wrap gap-2">
            <ActBtn tone="danger" busy={busy} onClick={() => run(() => call(`/api/orders/${o.id}/cancel-review`, 'POST', { action: 'approve' }), 'Cancellation approved', () => `Hi, your order ${n} has been cancelled as you asked.${o.paymentStatus === 'paid' ? ' Your refund is on its way.' : ''}`)}>Approve cancellation</ActBtn>
            <ActBtn busy={busy} disabled={needReason} onClick={() => run(() => call(`/api/orders/${o.id}/cancel-review`, 'POST', { action: 'reject', note: text.trim() }), 'Cancellation rejected', () => `Hi, we could not cancel order ${n}: ${text.trim()}`)}>Reject</ActBtn>
          </div>
        </Panel>
      )}

      {o && open === 'address' && o.addressRequest && (
        <Panel title={`New address asked for ${n}`}>
          <Note>{o.addressRequest.text}</Note>
          {reasonField('Reason (needed to reject)')}
          <div className="flex flex-wrap gap-2">
            <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`${A}/${o.id}/address-change`, 'POST', { requestId: o.addressRequest!.id, action: 'approve' }), 'Address updated', () => `Hi, the delivery address for order ${n} is now ${o.addressRequest!.text}.`)}>Approve change</ActBtn>
            <ActBtn busy={busy} disabled={needReason} onClick={() => run(() => call(`${A}/${o.id}/address-change`, 'POST', { requestId: o.addressRequest!.id, action: 'reject', adminNotes: text.trim() }), 'Address change rejected', () => `Hi, we could not change the delivery address for order ${n}: ${text.trim()}`)}>Reject</ActBtn>
          </div>
        </Panel>
      )}

      {o && open === 'variant' && (
        <Panel title={`Change a variant on ${n}`}>
          {itemSelect(loadVariants)}
          {itemId && variants && !variants.length && <Note>This item has no other variant to switch to.</Note>}
          {variants && variants.length > 0 && (
            <select value={variantId} onChange={e => setVariantId(e.target.value)} aria-label="New variant" className={inputCls}>
              <option value="">Pick the new variant</option>
              {variants.map(v => <option key={v.id} value={v.id}>{v.name} · {inr(v.effectivePrice)}</option>)}
            </select>
          )}
          <label className="flex items-start gap-2 text-xs text-foreground">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={settle} onChange={e => setSettle(e.target.checked)} />
            <span className="min-w-0">Settle the price difference (the customer pays or is refunded)</span>
          </label>
          <Note>The customer is asked to approve it and told by the store’s own notification.</Note>
          <ActBtn tone="primary" busy={busy} disabled={!itemId || !variantId} onClick={() => {
            const v = variants?.find(x => x.id === variantId)
            run(() => call(`${A}/${o.id}/variant-change`, 'POST', { orderItemId: itemId, newVariantId: v?.kind === 'variant' ? v.id : null, newSubVariantId: v?.kind === 'sub' ? v.id : null, settlePayment: settle }), 'Variant change proposed', () => `Hi, we proposed a change on order ${n}: ${v?.name}. Please approve it on your order page.`)
          }}>Propose change</ActBtn>
        </Panel>
      )}

      {o && open === 'unavailable' && (
        <Panel title="Ask about an unavailable item">
          {itemSelect(setItemId)}
          <Note>The customer is asked by the store’s own message (email and WhatsApp); nothing else goes out.</Note>
          <ActBtn tone="primary" busy={busy} disabled={!itemId} onClick={() => run(() => call(`${A}/${o.id}/items/${itemId}/ask-unavailable`, 'POST'), 'Customer asked')}>Ask the customer</ActBtn>
        </Panel>
      )}

      {o && open === 'return' && o.returnRequest && (
        <Panel title={`Return for ${n} (${o.returnRequest.type})`}>
          {reasonField('Reason (needed to reject)')}
          <div className="flex flex-wrap gap-2">
            {o.status === 'return_requested' && (
              <>
                <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`/api/orders/${o.id}/return-review`, 'POST', { action: 'approve', adminNotes: text.trim() || undefined }), 'Return approved', () => `Hi, your return for order ${n} is approved. We will arrange the pickup.`)}>Approve return</ActBtn>
                <ActBtn busy={busy} disabled={needReason} onClick={() => run(() => call(`/api/orders/${o.id}/return-review`, 'POST', { action: 'reject', adminNotes: text.trim() }), 'Return rejected', () => `Hi, we could not accept the return for order ${n}: ${text.trim()}`)}>Reject</ActBtn>
              </>
            )}
            {o.status === 'return_approved' && <ActBtn busy={busy} onClick={() => run(() => call(`/api/orders/${o.id}/return-review`, 'POST', { action: 'mark_received', adminNotes: text.trim() || undefined }), 'Marked as received')}>Mark received</ActBtn>}
          </div>
        </Panel>
      )}

      {o && open === 'rvp' && (
        <Panel title={`Book the return pickup for ${n}`}>
          <Note>Books a Delhivery reverse pickup from the customer’s address.</Note>
          <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`${A}/${o.id}/create-rvp-shipment`, 'POST', {}), 'Pickup booked', d => `Hi, the pickup for your return of order ${n} is booked${d?.awb ? ` (AWB ${d.awb})` : ''}. Please keep the parcel ready.`)}>Book pickup</ActBtn>
        </Panel>
      )}

      {o && open === 'ship' && (
        <Panel title={`Create the shipment for ${n}`}>
          <Note>Registers the parcel with Delhivery from the default pickup location and gives it an AWB.</Note>
          <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`${A}/${o.id}/create-shipment`, 'POST', {}), 'Shipment created', d => `Hi, your order ${n} is on its way${d?.awb ? ` (AWB ${d.awb})` : ''}.`)}>Create shipment</ActBtn>
        </Panel>
      )}

      {o && open === 'refund' && (
        <Panel title={`Refund ${n}?`}>
          <Note tone="warn">Refunds the full amount paid ({inr(o.total)}) to the customer’s original payment method. This cannot be undone.</Note>
          {reasonField('Reason (kept in the audit log)')}
          <ActBtn tone="danger" busy={busy} disabled={needReason} onClick={() => run(() => call(`/api/orders/${o.id}/refund`, 'POST', { reason: text.trim() }), 'Refund started', () => `Hi, we have started the refund of ${inr(o.total)} for order ${n}. It reaches your original payment method in a few working days.`)}>Confirm refund of {inr(o.total)}</ActBtn>
        </Panel>
      )}

      {o && open === 'charge' && (
        <Panel title="Record Delhivery’s charge">
          <Note>For your books, not the customer: the weight Delhivery charged (the charge is priced from it), or the charged amount.</Note>
          <div className="flex gap-2">
            <input type="number" min="0" step="0.01" value={weight} onChange={e => setWeight(e.target.value)} aria-label="Charged weight in kg" placeholder="Weight (kg)" className={inputCls} />
            <input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} aria-label="Charged amount in rupees" placeholder="Amount (₹)" className={inputCls} />
          </div>
          <ActBtn tone="primary" busy={busy} disabled={!(Number(weight) > 0 || Number(amount) > 0)} onClick={() => run(() => call(`${A}/${o.id}/delivery-charge`, 'POST', { ...(Number(weight) > 0 ? { chargedWeightKg: Number(weight) } : {}), ...(Number(amount) > 0 ? { chargedAmount: Number(amount) } : {}) }), 'Delivery charge saved')}>Save</ActBtn>
        </Panel>
      )}

      {o && open === 'track' && (
        <Panel title={`Shipment ${o.returnRequest?.rvpAwb && !o.awb ? o.returnRequest.rvpAwb : o.awb}`}>
          {tracking && (
            <div className="space-y-0.5 text-xs text-foreground">
              <p>{tracking.status || tracking.shipmentStatus || 'No update yet'}</p>
              {tracking.expectedDelivery && <p className="text-foreground-muted">Expected {String(tracking.expectedDelivery).slice(0, 10)}</p>}
              {(tracking.scans ?? []).slice(0, 3).map((s: any, i: number) => <p key={i} className="text-foreground-muted [overflow-wrap:anywhere]">{s.activity}{s.location ? ` · ${s.location}` : ''}</p>)}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <ActBtn busy={busy} onClick={async () => {
              setBusy(true)
              const r = await call<{ tracking: any }>(o.awb ? `${A}/${o.id}/track?refresh=1` : `${A}/${o.id}/track-rvp`)
              setBusy(false)
              if (!r.ok) return toast.error(r.error ?? 'Tracking is not available')
              setTracking(r.data.tracking ?? {})
              const t = r.data.tracking
              if (t) setTell(`Hi, update on order ${n}: ${t.status || t.shipmentStatus || 'on its way'}${t.expectedDelivery ? `, expected by ${String(t.expectedDelivery).slice(0, 10)}` : ''}${o.trackingUrl ? `. Track it: ${o.trackingUrl}` : ''}`)
            }}>Check now</ActBtn>
          </div>
        </Panel>
      )}

      {tell && (
        <Panel title="Tell the customer">
          <Note>{tell}</Note>
          <div className="flex flex-wrap gap-2">
            <ActBtn tone="primary" onClick={tellCustomer}>Put it in the message box</ActBtn>
            <ActBtn onClick={() => setTell(null)}>Skip</ActBtn>
          </div>
        </Panel>
      )}
    </div>
  )
}

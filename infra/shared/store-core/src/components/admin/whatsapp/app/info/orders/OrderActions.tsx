'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useActionToast } from '@/components/admin/kit/toast'
import AdminSelect from '@/components/admin/AdminSelect'
import { useMoneyText } from '@/components/admin/support/ops-api'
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
  const money = useMoneyText()
  const toast = useActionToast()
  const t = useTranslations('admin.customers')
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
    else toast.error(r.error ?? t('waApp.orders.loadFailed'))
  }, [chat.id, toast, t])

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

  // i18n-keys: admin.customers.waApp.orders.error.*
  const why = (r: CallResult, fallback: string) => (r.code ? t(`waApp.orders.error.${r.code}`) : r.error ?? fallback)

  // i18n-keys: admin.customers.waApp.orders.status.*
  // i18n-keys: admin.customers.waApp.orders.payment.*
  // i18n-keys: admin.customers.waApp.orders.returnType.*
  const word = (group: 'status' | 'payment' | 'returnType', v: string) => {
    const key = `waApp.orders.${group}.${v}`
    return t.has(key) ? t(key) : v
  }

  /** Run one endpoint call; on success refresh and offer the "tell the customer" text. */
  const run = async (req: () => Promise<CallResult>, ok: string, message?: (data: any) => string | null) => {
    setBusy(true)
    const r = await req()
    setBusy(false)
    if (!r.ok) return toast.error(why(r, t('waApp.orders.failed')))
    toast.success(ok)
    setOpen(null)
    setTell(message ? message(r.data) : null)
    reload()
    loadInfo(orderId)
  }

  const tellCustomer = () => {
    if (!tell) return
    if (fillComposer(chat.id, tell)) setTell(null)
    else toast.info(t('waApp.orders.openBox'))
  }

  const loadVariants = async (id: string) => {
    setItemId(id)
    setVariants(null)
    setVariantId('')
    const it = info?.items.find(i => i.id === id)
    if (!it?.productId) return
    const r = await call<{ variants: any[]; subVariants: any[] }>(`${A}/${orderId}/variant-change?productId=${it.productId}&orderItemId=${id}`)
    if (!r.ok) return toast.error(why(r, t('waApp.orders.variantsFailed')))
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
    <AdminSelect xs className="w-full" ariaLabel={t('waApp.orders.item')} value={itemId} onChange={onChange} placeholder={t('waApp.orders.pickItem')} options={(o?.items ?? []).map(i => ({ value: i.id, label: `${i.name}${i.variantName ? ` (${i.variantName})` : ''} × ${i.qty}` }))} />
  )

  return (
    <div className="space-y-2">
      {!orders.length ? (
        <Note>{ctx ? t('waApp.orders.none') : t('waApp.loading')}</Note>
      ) : (
        <AdminSelect xs className="w-full" ariaLabel={t('waApp.orders.order')} value={orderId} onChange={pick} placeholder={t('waApp.orders.pickOrder')} options={orders.map(x => ({ value: x.id, label: `#${x.number} · ${word('status', x.status)}${x.paymentStatus ? ` · ${word('payment', x.paymentStatus)}` : ''} · ${money(x.total)}` }))} />
      )}

      {o && !actions.length && <Note>{t('waApp.orders.nothing')}</Note>}
      {o && actions.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {actions.map(a => (
            <button key={a.key} type="button" aria-pressed={open === a.key} onClick={() => choose(a.key)} className={`h-7 whitespace-nowrap rounded-full border px-3 text-xs font-medium max-md:relative max-md:hit-44 ${open === a.key ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/20 dark:text-primary-300' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}>
              {t(`waApp.orders.action.${a.key}`)}
            </button>
          ))}
        </div>
      )}

      {o && open === 'cancel' && (
        <Panel title={t('waApp.orders.cancel.title', { number: n })}>
          <Note>{o.source === 'offline' ? t('waApp.orders.cancel.offlineNote') : t('waApp.orders.cancel.note')}</Note>
          <ActBtn tone="danger" busy={busy} onClick={() => run(() => (o.source === 'offline' ? call(`${A}/${o.id}/cancel`, 'POST') : call(`/api/orders/${o.id}`, 'PATCH', { status: 'cancelled' })), t('waApp.orders.cancel.done'), () => `Hi, your order ${n} has been cancelled.${o.paymentStatus === 'paid' ? ' We will refund the amount you paid shortly.' : ''}`)}>{t('waApp.orders.cancel.confirm')}</ActBtn>
        </Panel>
      )}

      {o && open === 'cancel_review' && (
        <Panel title={t('waApp.orders.review.title', { number: n })}>
          {reasonField(t('waApp.orders.reasonReject'))}
          <div className="flex flex-wrap gap-2">
            <ActBtn tone="danger" busy={busy} onClick={() => run(() => call(`/api/orders/${o.id}/cancel-review`, 'POST', { action: 'approve' }), t('waApp.orders.review.approved'), () => `Hi, your order ${n} has been cancelled as you asked.${o.paymentStatus === 'paid' ? ' Your refund is on its way.' : ''}`)}>{t('waApp.orders.review.approve')}</ActBtn>
            <ActBtn busy={busy} disabled={needReason} onClick={() => run(() => call(`/api/orders/${o.id}/cancel-review`, 'POST', { action: 'reject', note: text.trim() }), t('waApp.orders.review.rejected'), () => `Hi, we could not cancel order ${n}: ${text.trim()}`)}>{t('waApp.orders.reject')}</ActBtn>
          </div>
        </Panel>
      )}

      {o && open === 'address' && o.addressRequest && (
        <Panel title={t('waApp.orders.address.title', { number: n })}>
          <Note>{o.addressRequest.text}</Note>
          {reasonField(t('waApp.orders.reasonReject'))}
          <div className="flex flex-wrap gap-2">
            <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`${A}/${o.id}/address-change`, 'POST', { requestId: o.addressRequest!.id, action: 'approve' }), t('waApp.orders.address.updated'), () => `Hi, the delivery address for order ${n} is now ${o.addressRequest!.text}.`)}>{t('waApp.orders.address.approve')}</ActBtn>
            <ActBtn busy={busy} disabled={needReason} onClick={() => run(() => call(`${A}/${o.id}/address-change`, 'POST', { requestId: o.addressRequest!.id, action: 'reject', adminNotes: text.trim() }), t('waApp.orders.address.rejected'), () => `Hi, we could not change the delivery address for order ${n}: ${text.trim()}`)}>{t('waApp.orders.reject')}</ActBtn>
          </div>
        </Panel>
      )}

      {o && open === 'variant' && (
        <Panel title={t('waApp.orders.variant.title', { number: n })}>
          {itemSelect(loadVariants)}
          {itemId && variants && !variants.length && <Note>{t('waApp.orders.variant.none')}</Note>}
          {variants && variants.length > 0 && (
            <AdminSelect xs className="w-full" ariaLabel={t('waApp.orders.variant.new')} value={variantId} onChange={setVariantId} placeholder={t('waApp.orders.variant.pick')} options={variants.map(v => ({ value: v.id, label: `${v.name} · ${money(v.effectivePrice)}` }))} />
          )}
          <label className="flex items-start gap-2 text-xs text-foreground">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={settle} onChange={e => setSettle(e.target.checked)} />
            <span className="min-w-0">{t('waApp.orders.variant.settle')}</span>
          </label>
          <Note>{t('waApp.orders.variant.note')}</Note>
          <ActBtn tone="primary" busy={busy} disabled={!itemId || !variantId} onClick={() => {
            const v = variants?.find(x => x.id === variantId)
            run(() => call(`${A}/${o.id}/variant-change`, 'POST', { orderItemId: itemId, newVariantId: v?.kind === 'variant' ? v.id : null, newSubVariantId: v?.kind === 'sub' ? v.id : null, settlePayment: settle }), t('waApp.orders.variant.proposed'), () => `Hi, we proposed a change on order ${n}: ${v?.name}. Please approve it on your order page.`)
          }}>{t('waApp.orders.variant.propose')}</ActBtn>
        </Panel>
      )}

      {o && open === 'unavailable' && (
        <Panel title={t('waApp.orders.action.unavailable')}>
          {itemSelect(setItemId)}
          <Note>{t('waApp.orders.unavailable.note')}</Note>
          <ActBtn tone="primary" busy={busy} disabled={!itemId} onClick={() => run(() => call(`${A}/${o.id}/items/${itemId}/ask-unavailable`, 'POST'), t('waApp.orders.unavailable.asked'))}>{t('waApp.orders.unavailable.ask')}</ActBtn>
        </Panel>
      )}

      {o && open === 'return' && o.returnRequest && (
        <Panel title={t('waApp.orders.returns.title', { number: n, type: word('returnType', o.returnRequest.type) })}>
          {reasonField(t('waApp.orders.reasonReject'))}
          <div className="flex flex-wrap gap-2">
            {o.status === 'return_requested' && (
              <>
                <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`/api/orders/${o.id}/return-review`, 'POST', { action: 'approve', adminNotes: text.trim() || undefined }), t('waApp.orders.returns.approved'), () => `Hi, your return for order ${n} is approved. We will arrange the pickup.`)}>{t('waApp.orders.returns.approve')}</ActBtn>
                <ActBtn busy={busy} disabled={needReason} onClick={() => run(() => call(`/api/orders/${o.id}/return-review`, 'POST', { action: 'reject', adminNotes: text.trim() }), t('waApp.orders.returns.rejected'), () => `Hi, we could not accept the return for order ${n}: ${text.trim()}`)}>{t('waApp.orders.reject')}</ActBtn>
              </>
            )}
            {o.status === 'return_approved' && <ActBtn busy={busy} onClick={() => run(() => call(`/api/orders/${o.id}/return-review`, 'POST', { action: 'mark_received', adminNotes: text.trim() || undefined }), t('waApp.orders.returns.received'))}>{t('waApp.orders.returns.markReceived')}</ActBtn>}
          </div>
        </Panel>
      )}

      {o && open === 'rvp' && (
        <Panel title={t('waApp.orders.pickup.title', { number: n })}>
          <Note>{t('waApp.orders.pickup.note')}</Note>
          <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`${A}/${o.id}/create-rvp-shipment`, 'POST', {}), t('waApp.orders.pickup.booked'), d => `Hi, the pickup for your return of order ${n} is booked${d?.awb ? ` (AWB ${d.awb})` : ''}. Please keep the parcel ready.`)}>{t('waApp.orders.pickup.book')}</ActBtn>
        </Panel>
      )}

      {o && open === 'ship' && (
        <Panel title={t('waApp.orders.ship.title', { number: n })}>
          <Note>{t('waApp.orders.ship.note')}</Note>
          <ActBtn tone="primary" busy={busy} onClick={() => run(() => call(`${A}/${o.id}/create-shipment`, 'POST', {}), t('waApp.orders.ship.created'), d => `Hi, your order ${n} is on its way${d?.awb ? ` (AWB ${d.awb})` : ''}.`)}>{t('waApp.orders.action.ship')}</ActBtn>
        </Panel>
      )}

      {o && open === 'refund' && (
        <Panel title={t('waApp.orders.refund.title', { number: n })}>
          <Note tone="warn">{t('waApp.orders.refund.note', { amount: money(o.total) })}</Note>
          {reasonField(t('waApp.orders.refund.reason'))}
          <ActBtn tone="danger" busy={busy} disabled={needReason} onClick={() => run(() => call(`/api/orders/${o.id}/refund`, 'POST', { reason: text.trim() }), t('waApp.orders.refund.started'), () => `Hi, we have started the refund of ${money(o.total)} for order ${n}. It reaches your original payment method in a few working days.`)}>{t('waApp.orders.refund.confirm', { amount: money(o.total) })}</ActBtn>
        </Panel>
      )}

      {o && open === 'charge' && (
        <Panel title={t('waApp.orders.charge.title')}>
          <Note>{t('waApp.orders.charge.note')}</Note>
          <div className="flex gap-2">
            <input type="number" min="0" step="0.01" value={weight} onChange={e => setWeight(e.target.value)} aria-label={t('waApp.orders.charge.weightLabel')} placeholder={t('waApp.orders.charge.weight')} className={inputCls} />
            <input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} aria-label={t('waApp.orders.charge.amountLabel')} placeholder={t('waApp.orders.charge.amount')} className={inputCls} />
          </div>
          <ActBtn tone="primary" busy={busy} disabled={!(Number(weight) > 0 || Number(amount) > 0)} onClick={() => run(() => call(`${A}/${o.id}/delivery-charge`, 'POST', { ...(Number(weight) > 0 ? { chargedWeightKg: Number(weight) } : {}), ...(Number(amount) > 0 ? { chargedAmount: Number(amount) } : {}) }), t('waApp.orders.charge.saved'))}>{t('waApp.save')}</ActBtn>
        </Panel>
      )}

      {o && open === 'track' && (
        <Panel title={t('waApp.orders.track.title', { awb: String(o.returnRequest?.rvpAwb && !o.awb ? o.returnRequest.rvpAwb : o.awb) })}>
          {tracking && (
            <div className="space-y-0.5 text-xs text-foreground">
              <p>{tracking.status || tracking.shipmentStatus || t('waApp.orders.track.noUpdate')}</p>
              {tracking.expectedDelivery && <p className="text-foreground-muted">{t('waApp.orders.track.expected', { date: String(tracking.expectedDelivery).slice(0, 10) })}</p>}
              {(tracking.scans ?? []).slice(0, 3).map((s: any, i: number) => <p key={i} className="text-foreground-muted [overflow-wrap:anywhere]">{s.activity}{s.location ? ` · ${s.location}` : ''}</p>)}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <ActBtn busy={busy} onClick={async () => {
              setBusy(true)
              const r = await call<{ tracking: any }>(o.awb ? `${A}/${o.id}/track?refresh=1` : `${A}/${o.id}/track-rvp`)
              setBusy(false)
              if (!r.ok) return toast.error(why(r, t('waApp.orders.track.unavailable')))
              setTracking(r.data.tracking ?? {})
              const latest = r.data.tracking
              if (latest) setTell(`Hi, update on order ${n}: ${latest.status || latest.shipmentStatus || 'on its way'}${latest.expectedDelivery ? `, expected by ${String(latest.expectedDelivery).slice(0, 10)}` : ''}${o.trackingUrl ? `. Track it: ${o.trackingUrl}` : ''}`)
            }}>{t('waApp.orders.track.check')}</ActBtn>
          </div>
        </Panel>
      )}

      {tell && (
        <Panel title={t('waApp.orders.tell.title')}>
          <Note>{tell}</Note>
          <div className="flex flex-wrap gap-2">
            <ActBtn tone="primary" onClick={tellCustomer}>{t('waApp.orders.tell.put')}</ActBtn>
            <ActBtn onClick={() => setTell(null)}>{t('waApp.orders.tell.skip')}</ActBtn>
          </div>
        </Panel>
      )}
    </div>
  )
}

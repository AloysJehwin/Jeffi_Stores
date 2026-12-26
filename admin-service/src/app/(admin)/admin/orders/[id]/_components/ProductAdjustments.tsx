'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import AdminSelect from '@/components/admin/AdminSelect'
import { RequireWrite } from '@/contexts/AdminScopesContext'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useLiveHold, useLiveRefresh } from '@/lib/client/live-refresh'

// Product adjustments on a confirmed, unshipped order: switch lines to another product / variant / sub-variant /
// selling unit, change quantities or remove lines in one go. The customer approves; the net difference is
// refunded or collected when "Settle payment" is on, absorbed into the COD total, or waived when it's off; an order not paid yet
// moves no money, the customer pays the new total. Staff can record that the customer agreed (by phone, in a reply).
// Asking the customer about an unavailable line is its own card (ItemUnavailableCard).

export interface AdjustableItem {
  id: string
  productId: string
  productName: string
  quantity: number
  unit: string | null
  unitPrice: number
  totalPrice: number
  isDigital?: boolean
}

type Action = 'keep' | 'switch' | 'quantity' | 'remove'
interface Unit { unit: string; display_label: string | null; factor: number; is_base: boolean }
interface LineState {
  action: Action
  quantity: string
  target: { productId: string; variantId: string | null; subVariantId: string | null; label: string } | null
  unit: string
  units: Unit[]
}

const inr = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const inputCls = 'w-full px-2.5 h-control-sm rounded-lg border border-border-secondary bg-surface text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500'

export default function ProductAdjustments({ orderId, items }: { orderId: string; items: AdjustableItem[] }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  // India keeps its own figures; abroad, the store's currency.
  const india = useStoreIsIndia()
  const money = (n: number) => (india ? inr(n) : f.money(Math.abs(n)))
  const statusLabels: Record<string, string> = {
    pending_customer: t('orders.adjust.status.pendingCustomer'),
    awaiting_payment: t('orders.adjust.status.awaitingPayment'),
    applied: t('orders.adjust.status.applied'),
    rejected: t('orders.adjust.status.rejected'),
    cancelled: t('orders.adjust.status.cancelled'),
  }
  const { showToast } = useToast()
  const confirm = useConfirm()
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState<Record<string, LineState>>({})
  const [settle, setSettle] = useState(true)
  const [notes, setNotes] = useState('')
  const [preview, setPreview] = useState<any>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<any[]>([])
  const [names, setNames] = useState<Record<string, string>>({})

  const loadHistory = useCallback(async () => {
    const r = await fetch(`/api/admin/orders/${orderId}/adjustments`, { credentials: 'include' })
    if (r.ok) setHistory((await r.json()).history || [])
  }, [orderId])
  useEffect(() => { loadHistory() }, [loadHistory])
  useLiveRefresh(() => void loadHistory().catch(() => {}))
  // The page's lines stay put while an adjustment is being drafted.
  useLiveHold(open)

  const pending = history.some(h => h.status === 'pending_customer' || h.status === 'awaiting_payment')
  const line = (id: string): LineState => lines[id] ?? { action: 'keep', quantity: '', target: null, unit: '', units: [] }
  const setLine = (id: string, patch: Partial<LineState>) => setLines(p => ({ ...p, [id]: { ...line(id), ...patch } }))

  type Payload = { orderItemId: string; action: 'switch' | 'quantity' | 'remove'; productId?: string; variantId?: string | null; subVariantId?: string | null; unit?: string | null; quantity?: number }
  const payload = useMemo(
    () =>
      items.flatMap((it): Payload[] => {
        const l = line(it.id)
        if (l.action === 'keep') return []
        if (l.action === 'remove') return [{ orderItemId: it.id, action: 'remove' as const }]
        const quantity = Number(l.quantity || it.quantity)
        if (l.action === 'quantity') return quantity === it.quantity ? [] : [{ orderItemId: it.id, action: 'quantity' as const, quantity }]
        if (!l.target) return []
        return [{ orderItemId: it.id, action: 'switch' as const, productId: l.target.productId, variantId: l.target.variantId, subVariantId: l.target.subVariantId, unit: l.unit || null, quantity }]
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lines, items]
  )

  // Live preview from the server (same pricing as checkout).
  useEffect(() => {
    if (!open || !payload.length) { setPreview(null); setPreviewError(null); return }
    const timer = setTimeout(async () => {
      const r = await fetch(`/api/admin/orders/${orderId}/adjustments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ lines: payload, settlePayment: settle, dryRun: true }),
      })
      const d = await r.json().catch(() => ({}))
      if (r.ok) { setPreview(d.preview); setPreviewError(null) } else { setPreview(null); setPreviewError(d.error || t('orders.adjust.priceFailed')) }
    }, 400)
    return () => clearTimeout(timer)
  }, [open, payload, settle, orderId, t])

  async function pickTarget(itemId: string, s: { id: string; label: string }) {
    const p = s.id.split('|')
    const target = { productId: p[0], variantId: p[1] || null, subVariantId: p[7] || null, label: s.label }
    const q = new URLSearchParams({ chain: '1', ...(target.variantId ? { variant_id: target.variantId } : {}), ...(target.subVariantId ? { sub_variant_id: target.subVariantId } : {}) })
    const r = await fetch(`/api/admin/products/${target.productId}/units?${q}`, { credentials: 'include' })
    const units: Unit[] = r.ok ? ((await r.json()).units || []).map((u: any) => ({ ...u, factor: Number(u.factor) || 1 })) : []
    setLine(itemId, { target, units, unit: units[0]?.unit ?? '' })
    setNames(n => ({ ...n, [itemId]: s.label }))
  }

  async function submit() {
    setBusy(true)
    try {
      const r = await fetch(`/api/admin/orders/${orderId}/adjustments`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ lines: payload, settlePayment: settle, adminNotes: notes || null }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { showToast(d.error || t('orders.adjust.sendFailed'), 'error'); return }
      showToast(t('orders.adjust.sent'), 'success')
      setLines({}); setNotes(''); setPreview(null); setOpen(false)
      await loadHistory()
    } finally {
      setBusy(false)
    }
  }

  async function cancel(id: string) {
    const r = await fetch(`/api/admin/orders/${orderId}/adjustments/${id}/cancel`, { method: 'POST', credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) showToast(d.error || t('orders.adjust.cancelFailed'), 'error')
    else { showToast(t('orders.adjust.cancelled'), 'success'); loadHistory() }
  }

  async function agree(h: any) {
    const diff = Number(h.net_diff)
    const kind = h.settlement_type === 'refund' ? 'refund' : h.settlement_type === 'cod_adjust' ? 'delivery' : h.unpaid && diff !== 0 ? 'pays' : 'same'
    const ok = await confirm({
      title: t('orders.adjust.agreeTitle'),
      message: t('orders.adjust.agreeMessage', {
        kind,
        amount: money(kind === 'refund' ? diff : Number(h.new_total)),
        before: money(Number(h.old_total)),
        heading: t('orders.adjust.refundHeading'),
      }),
      confirmLabel: t('orders.adjust.agreeConfirm'),
    })
    if (!ok) return
    const r = await fetch(`/api/admin/orders/${orderId}/adjustments/${h.id}/agree`, { method: 'POST', credentials: 'include' })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) showToast(d.error || t('orders.adjust.agreeFailed'), 'error')
    else { showToast(t('orders.adjust.agreed'), 'success'); loadHistory() }
  }

  const net = preview?.netDiff ?? 0
  return (
    <div className="rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('orders.adjust.title')}</h3>
          <p className="text-xs text-foreground-muted">{t('orders.adjust.hint')}</p>
        </div>
        <RequireWrite scope="orders:write">
          {!open && !pending && (
            <button type="button" onClick={() => setOpen(true)} className="h-control-sm shrink-0 whitespace-nowrap px-3 rounded-lg text-xs font-semibold bg-accent-500 hover:bg-accent-600 text-white">
              {t('orders.adjust.open')}
            </button>
          )}
        </RequireWrite>
      </div>

      {open && (
        <div className="space-y-3">
          {items.map(it => {
            const l = line(it.id)
            const pv = preview?.lines?.find((x: any) => x.orderItemId === it.id)
            return (
              <div key={it.id} className={`rounded-lg border p-3 space-y-2 ${l.action === 'remove' ? 'border-red-500/40 bg-red-500/5' : 'border-border-default'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className={`text-sm font-medium truncate ${l.action === 'remove' ? 'line-through text-foreground-muted' : 'text-foreground'}`} title={it.productName}>{it.productName}</p>
                    <p className="text-xs text-foreground-muted">{it.quantity}{it.unit ? ` ${it.unit}` : ''} × {money(it.unitPrice)} = {money(it.totalPrice)}</p>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(['keep', 'switch', 'quantity', 'remove'] as Action[])
                      .filter(a => !it.isDigital || a === 'keep' || a === 'remove')
                      .map(a => (
                        <button key={a} type="button" onClick={() => setLine(it.id, { action: a, quantity: l.quantity || String(it.quantity) })}
                          className={`h-control-sm px-2.5 rounded-md text-xs font-semibold border ${l.action === a ? 'bg-accent-500 border-accent-500 text-white' : 'border-border-default text-foreground hover:bg-surface-secondary'}`}>
                          {a === 'keep' ? t('orders.adjust.keep') : a === 'switch' ? t('orders.adjust.switch') : a === 'quantity' ? t('orders.adjust.changeQty') : tc('actions.remove')}
                        </button>
                      ))}
                  </div>
                </div>

                {l.action === 'switch' && (
                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_140px_100px] gap-2">
                    <AdminTypeahead type="line_items" value={names[it.id] ?? ''} onChange={v => setNames(n => ({ ...n, [it.id]: v }))}
                      onSelect={s => pickTarget(it.id, s)} inputClassName={inputCls} placeholder={t('orders.adjust.search')} />
                    {l.units.length > 1 ? (
                      <AdminSelect sm value={l.unit} onChange={v => setLine(it.id, { unit: v })}
                        options={l.units.map(u => ({
                          value: u.unit,
                          label: `${u.display_label || u.unit}${u.factor !== 1 ? ` ${t('orders.adjust.unitPieces', { count: u.factor })}` : ''}${u.is_base ? ` · ${t('orders.adjust.defaultUnit')}` : ''}`,
                        }))} />
                    ) : (
                      <div className="h-control-sm px-2.5 flex items-center text-xs text-foreground-muted border border-border-default rounded-lg">{l.units[0]?.display_label || l.units[0]?.unit || t('orders.adjust.unit')}</div>
                    )}
                    <input type="number" min="1" step="any" value={l.quantity} onChange={e => setLine(it.id, { quantity: e.target.value })} className={inputCls} aria-label={t('orders.adjust.quantity')} />
                  </div>
                )}
                {l.action === 'quantity' && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-foreground-muted">{t('orders.adjust.newQuantity')}</span>
                    <input type="number" min="1" step="any" value={l.quantity} onChange={e => setLine(it.id, { quantity: e.target.value })} className={`${inputCls} max-w-[120px]`} />
                  </div>
                )}
                {pv && (
                  <p className="text-xs text-foreground-secondary">
                    {pv.new ? `${pv.new.productName} · ${pv.new.quantity}${pv.new.unit ? ` ${pv.new.unit}` : ''} × ${money(pv.new.unitPrice)} = ${money(pv.new.total)} · ` : `${t('orders.adjust.removed')} · `}
                    <span className={pv.diff < 0 ? 'text-green-600' : pv.diff > 0 ? 'text-amber-600' : ''}>{pv.diff === 0 ? t('orders.adjust.noChange') : `${pv.diff < 0 ? '−' : '+'}${money(pv.diff)}`}</span>
                  </p>
                )}
              </div>
            )
          })}

          <label className="flex items-center gap-2 text-sm text-foreground">
            <input type="checkbox" checked={settle} onChange={e => setSettle(e.target.checked)} className="h-4 w-4 shrink-0 accent-accent-500" />
            {t('orders.adjust.settle')}
          </label>
          <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={2} placeholder={t('orders.adjust.notePlaceholder')} className={`${inputCls} h-auto py-2 resize-none`} />

          {previewError && <p className="text-xs text-red-600">{previewError}</p>}
          {preview && (
            <div className="rounded-lg bg-surface-secondary p-3 text-sm space-y-1 tabular-nums">
              <div className="flex justify-between gap-3"><span className="text-foreground-muted">{t('orders.adjust.items')}</span><span>{money(preview.oldSubtotal)} → {money(preview.newSubtotal)}</span></div>
              {(preview.oldDiscount > 0 || preview.newDiscount > 0) && (
                <div className="flex justify-between gap-3"><span className="text-foreground-muted">{t('orders.adjust.discount')}</span><span>{money(preview.oldDiscount)} → {money(preview.newDiscount)}</span></div>
              )}
              <div className="flex justify-between gap-3"><span className="text-foreground-muted">{t('orders.adjust.orderTotal')}</span><span>{money(preview.oldTotal)} → {money(preview.newTotal)}</span></div>
              <div className="flex justify-between gap-3 font-semibold pt-1 border-t border-border-default">
                {preview.unpaid && preview.newTotal !== preview.oldTotal ? (
                  <>
                    <span>{t('orders.adjust.customerPays')}</span>
                    <span>{t('orders.adjust.insteadOf', { amount: money(preview.newTotal), before: money(preview.oldTotal) })}</span>
                  </>
                ) : (
                  <>
                    <span>
                      {preview.settlementType === 'refund' ? t('orders.adjust.refundToCustomer') : preview.settlementType === 'collect' ? t('orders.adjust.paysExtra')
                        : preview.settlementType === 'cod_adjust' ? t('orders.adjust.onDelivery') : net !== 0 ? t('orders.adjust.waived') : t('orders.adjust.noDifference')}
                    </span>
                    <span>{net !== 0 ? money(net) : '—'}</span>
                  </>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setOpen(false); setLines({}); setPreview(null) }} className="h-control px-4 rounded-lg text-sm font-semibold border border-border-default text-foreground hover:bg-surface-secondary">{tc('actions.cancel')}</button>
            <button type="button" onClick={submit} disabled={busy || !preview} className="h-control whitespace-nowrap px-4 rounded-lg text-sm font-semibold bg-accent-500 hover:bg-accent-600 text-white disabled:opacity-50">
              {busy ? t('orders.adjust.sending') : t('orders.adjust.send')}
            </button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <div className="space-y-2 pt-1">
          {history.map(h => (
            <div key={h.id} className="rounded-lg border border-border-default px-3 py-2 text-xs space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-foreground">
                  {statusLabels[h.status] ?? h.status}{h.legacy ? ` · ${t('orders.adjust.variantChange')}` : ''}
                  {h.refund_status === 'pending' && <span className="ms-1.5 text-amber-600">· {t('orders.adjust.refundPending', { heading: t('orders.adjust.refundHeading') })}</span>}
                  {h.refund_status === 'refunded' && <span className="ms-1.5 text-green-600">· {t('orders.adjust.refunded')}</span>}
                </span>
                <span className="text-foreground-muted">
                  {Number(h.net_diff) === 0
                    ? t('orders.adjust.historyNoDifference')
                    : h.unpaid
                      ? t('orders.adjust.historyPays', { amount: money(Number(h.new_total)), before: money(Number(h.old_total)) })
                    : Number(h.net_diff) < 0
                      ? t('orders.adjust.historyRefund', { amount: money(Number(h.net_diff)) })
                      : t('orders.adjust.historyExtra', { amount: money(Number(h.net_diff)) })}{' '}
                  · {f.date(h.created_at, { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </div>
              {(h.lines || []).map((l: any, i: number) => (
                <p key={i} className="text-foreground-secondary">
                  {l.action === 'remove' ? t('orders.adjust.removedItem', { name: String(l.old?.name) }) : `${l.old?.name} → ${l.new?.productName ?? ''}${l.new?.quantity ? ` × ${l.new.quantity}` : ''}`}
                </p>
              ))}
              {!h.legacy && (h.status === 'pending_customer' || h.status === 'awaiting_payment') && (
                <RequireWrite scope="orders:write">
                  <div className="flex flex-wrap items-center gap-x-4">
                    {h.status === 'pending_customer' && h.settlement_type !== 'collect' && (
                      <button type="button" onClick={() => agree(h)} className="inline-flex items-center max-md:min-h-11 font-semibold text-accent-600 hover:underline">{t('orders.adjust.customerAgreed')}</button>
                    )}
                    <button type="button" onClick={() => cancel(h.id)} className="text-red-600 hover:underline">{t('orders.adjust.cancelRequest')}</button>
                  </div>
                </RequireWrite>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

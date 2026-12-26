'use client'

import { useState, useEffect, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { returnRefund } from '@jeffi/api-contracts/src/return-refund'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import Link from 'next/link'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import AdminSelect from '@/components/admin/AdminSelect'
import { fmtQty } from '@/lib/shared/number-display'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useActionToast } from '@/components/admin/kit/toast'
import { NumberInput, TextArea, TextInput } from '@/components/admin/kit/form'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { Field, Fields } from '@/components/admin/kit/layout'
import Ltr from '@/components/ui/Ltr'
import type { RefundPlan } from '@/lib/orders/unpaid'

interface ReturnRequest {
  id: string
  type: 'refund' | 'replacement'
  status: string
  reason: string
  description?: string | null
  admin_notes?: string | null
  return_tracking_number?: string | null
  replacement_order_id?: string | null
  rvp_awb_number?: string | null
  rvp_delivery_charge?: number | string | null
  valuation_status?: string | null
  valuation_condition?: string | null
  valuation_notes?: string | null
  created_at: string
  items?: Array<{
    id: string
    product_name?: string | null
    variant_name?: string | null
    quantity: number
    unit_price: number
    refund_amount: number
  }> | null
}

interface ReturnReviewProps {
  orderId: string
  returnRequest: ReturnRequest
  replacementOrderNumber?: string | null
  /** The order's currency; the store's when not given. */
  currency?: string | null
  /** A request stored before its discount counted can ask for more: the total shown stops at it. */
  orderTotal?: number
  /** Part of an order that isn't paid comes back for a refund: it waits for the payment, then gives back this. */
  unpaidPart?: { amount: number } | null
  /** The refund return closed on an order nothing was paid for. */
  nothingPaid?: boolean
  /** What "Process Refund" does to this order now (lib/orders/unpaid refundPlan). */
  plan?: RefundPlan | null
  /** A withdrawal from the whole order (wholeWithdrawal): what goes back, everything paid, and the delivery costs in it. */
  withdrawal?: { amount: number; delivery: number } | null
  /** What the store keeps of the refund (returnChargeFor). */
  returnCharge?: number
}

// English: goes into the AI prompt. The screen shows the translated labels.
const REASON_LABELS: Record<string, string> = {
  defective: 'Defective product',
  wrong_item: 'Wrong item sent',
  not_as_described: 'Not as described',
  damaged: 'Damaged in transit',
  other: 'Other',
  withdrawal: 'Withdrawal, no reason given',
}

// Where an unpaid order is marked paid: the unpaid invoices on Finance → Receivables.
const RECEIVABLES = '/admin/financial?tab=receivables#c=section-overdue-invoices'

export default function ReturnReview({ orderId, returnRequest, replacementOrderNumber, currency: orderCurrency, orderTotal = Infinity, unpaidPart, nothingPaid, plan, withdrawal, returnCharge }: ReturnReviewProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  // Return pickups (RVP) go through Delhivery, India only: abroad staff type the return's tracking number.
  const india = useStoreIsIndia()
  const storeCurrency = useStoreConfig().region?.currency
  const currency = orderCurrency || storeCurrency
  // With paise, as everywhere; other currencies at their minor unit.
  const money = (n: number) => moneyText(n, currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const toReceivables = (chunks: ReactNode) => (
    <Link href={ap(RECEIVABLES)} className="font-medium text-accent-500 hover:underline">
      {chunks}
    </Link>
  )
  const reasonLabels: Record<string, string> = {
    defective: t('orders.returnReview.reasons.defective'),
    wrong_item: t('orders.returnReview.reasons.wrongItem'),
    not_as_described: t('orders.returnReview.reasons.notAsDescribed'),
    damaged: t('orders.returnReview.reasons.damaged'),
    other: t('orders.returnReview.reasons.other'),
    withdrawal: t('orders.returnReview.reasons.withdrawal'),
  }
  const typeLabels: Record<string, string> = {
    refund: t('orders.returnReview.types.refund'),
    replacement: t('orders.returnReview.types.replacement'),
  }
  const statusLabels: Record<string, string> = {
    pending_approval: t('orders.returnReview.statuses.pendingApproval'),
    approved: t('orders.returnReview.statuses.approved'),
    received: t('orders.returnReview.statuses.received'),
    completed: t('orders.returnReview.statuses.completed'),
    rejected: t('orders.returnReview.statuses.rejected'),
  }
  const conditionLabels: Record<string, string> = {
    good: t('orders.returnReview.conditions.good'),
    defective: t('orders.returnReview.conditions.defective'),
    damaged: t('orders.returnReview.conditions.damaged'),
  }
  const canWrite = useCanWrite('returns:write')
  const [adminNotes, setAdminNotes] = useState('')
  const [returnTrackingNumber, setReturnTrackingNumber] = useState('')
  const toast = useActionToast()
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Inline only for validation and the variant-pick prompt; responses are toasts.
  const [error, setError] = useState<string | null>(null)
  // Replacement variant picker: when the original variant/sub-variant of a
  // replacement item no longer exists, the process API returns 409 with the list of
  // items needing a pick (+ the product's active grains). We render dropdowns and
  // resubmit with the chosen grains.
  const [variantPick, setVariantPick] = useState<any[] | null>(null)
  const [pickSelections, setPickSelections] = useState<Record<string, string>>({})
  // Return destination: which warehouse the RVP is directed to.
  const [warehouses, setWarehouses] = useState<{ value: string; label: string }[]>([])
  const [pickupLocation, setPickupLocation] = useState('')
  // RVP delivery charge: reverse legs have no customer quote, so the admin enters it here; saving
  // debits the tenant wallet keyed to the RVP AWB.
  const chargeText = returnRequest.rvp_delivery_charge != null ? String(returnRequest.rvp_delivery_charge) : ''
  const [rvpCharge, setRvpCharge] = useState(chargeText)
  // A refresh brings the saved charge; a value being typed stays.
  const [seenCharge, setSeenCharge] = useState(chargeText)
  if (seenCharge !== chargeText) {
    setSeenCharge(chargeText)
    if (rvpCharge === seenCharge) setRvpCharge(chargeText)
  }
  const [rvpChargeSaving, setRvpChargeSaving] = useState(false)
  const [rvpChargeError, setRvpChargeError] = useState<string | null>(null)
  const router = useRouter()

  async function handleSaveRvpCharge() {
    const amount = Number(rvpCharge)
    if (!(amount >= 0) || !Number.isFinite(amount)) {
      setRvpChargeError(t('orders.returnReview.invalidAmount'))
      return
    }
    setRvpChargeSaving(true)
    setRvpChargeError(null)
    try {
      const res = await fetch(`/api/admin/returns/${returnRequest.id}/rvp-charge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ charge: amount }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || t('orders.returnReview.chargeFailed'))
      if (data.walletWarning) toast.warning(t('orders.returnReview.savedWarning', { warning: String(data.walletWarning) }))
      else toast.success(t('orders.returnReview.chargeSaved'))
      router.refresh()
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setRvpChargeSaving(false)
    }
  }

  useEffect(() => {
    if (!india) return
    fetch('/api/admin/delhivery/pickup-locations')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        const opts = Array.isArray(d?.locations)
          ? d.locations.map((w: { name: string }) => ({ value: w.name, label: w.name }))
          : []
        setWarehouses(opts)
        if (opts.length > 0) setPickupLocation(prev => prev || opts[0].value)
      })
      .catch(() => {})
  }, [india])

  async function handleCreateRVP() {
    setIsSubmitting(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/create-rvp-shipment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pickupLocation ? { pickupLocation } : {}),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('orders.returnReview.failed'))
      toast.success(t('orders.returnReview.rvpCreated', { awb: data.awb }))
      router.refresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  async function submit(
    action: string,
    replacementVariants?: Record<string, { variant_id: string | null; sub_variant_id: string | null }>
  ) {
    if (action === 'reject' && !adminNotes.trim()) {
      setError(t('orders.returnReview.rejectReasonRequired'))
      return
    }

    setIsSubmitting(true)
    setError(null)

    try {
      const response = await fetch(`/api/orders/${orderId}/return-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          adminNotes: adminNotes.trim() || undefined,
          returnTrackingNumber: returnTrackingNumber.trim() || undefined,
          ...(action === 'process' ? { restock: returnRequest.valuation_condition === 'good' } : {}),
          ...(replacementVariants ? { replacementVariants } : {}),
        }),
      })

      const data = await response.json()
      if (!response.ok) {
        // Replacement item(s) need a variant pick — surface the inline picker.
        if (response.status === 409 && data.error === 'variant_pick_required' && Array.isArray(data.needsVariantPick)) {
          setVariantPick(data.needsVariantPick)
          setError(t('orders.returnReview.variantGone'))
          return
        }
        if (data.code === 'unpaid_part') throw new Error(t('orders.returnReview.unpaidPart', { amount: money(Number(data.amount) || 0) }))
        if (data.code === 'refund_busy') throw new Error(t('orders.refund.busy'))
        if (data.code === 'already_processed') throw new Error(t('orders.returnReview.alreadyProcessed'))
        throw new Error(data.error || t('orders.returnReview.failed'))
      }

      // Success — clear any picker state.
      setVariantPick(null)
      setPickSelections({})

      if (action === 'process' && Array.isArray(data.stockWarnings) && data.stockWarnings.length > 0) {
        toast.warning(t('orders.returnReview.stockNotRestored', { count: data.stockWarnings.length }))
      }

      if (action === 'process' && data.refundFailed) {
        toast.warning(t('orders.returnReview.refundManual'))
      } else if (action === 'approve') {
        toast.success(t('orders.returnReview.approved'))
      } else if (action === 'reject') {
        toast.success(t('orders.returnReview.rejected'))
      } else if (action === 'mark_received') {
        toast.success(t('orders.returnReview.received'))
      } else if (action === 'process') {
        if (data.replacementOrderNumber) {
          toast.success(t('orders.returnReview.replacementCreated', { number: String(data.replacementOrderNumber) }))
        } else if (data.nothingPaid) {
          toast.success(t('orders.returnReview.nothingPaid'))
        } else if (Number(data.stillOwed) > 0) {
          toast.warning(t('orders.returnReview.partRefund', { sent: money(Number(data.refundedAmount) || 0), owed: money(Number(data.stillOwed)) }))
        } else if (typeof data.netRefund === 'number' && data.netRefund <= 0 && Number(data.charge) > 0) {
          toast.success(
            t('orders.returnReview.chargeCovers', { charge: money(Number(data.charge)), amount: money(Number(data.grossRefund)) })
          )
        } else if (!india || data.refunded === false) {
          // No gateway abroad, or none took this payment (a transfer, UPI, cash): the money goes back by hand, after the return is closed.
          toast.success(t('orders.returnReview.abroad.refundNext'))
        } else if (typeof data.netRefund === 'number' && Number(data.charge) > 0) {
          toast.success(
            t('orders.returnReview.netRefund', {
              net: money(Number(data.netRefund)),
              gross: money(Number(data.grossRefund)),
              charge: money(Number(data.charge)),
            })
          )
        } else {
          toast.success(t('orders.returnReview.refunded'))
        }
      }

      router.refresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const { status, type, reason, description, admin_notes, return_tracking_number } = returnRequest
  // The step that finishes the return shows: its sentence says what pressing it does.
  const finishing = status === 'received' && returnRequest.valuation_status === 'approved'
  const refund = returnRefund((returnRequest.items ?? []).map(i => parseFloat(String(i.refund_amount))), returnCharge, orderTotal)

  function nextStep(): ReactNode {
    if (type !== 'refund') return t('orders.returnReview.issueReplacement')
    switch (plan?.kind) {
      case 'unpaid_part':
        return t.rich('orders.returnReview.unpaidPartLinked', { amount: money(plan.amount), link: toReceivables })
      case 'nothing_paid':
        return t('orders.returnReview.next.nothingPaid')
      case 'charge_covers':
        return t('orders.returnReview.next.chargeCovers', { charge: money(plan.charge), amount: money(plan.gross) })
      case 'recorded':
        return t('orders.returnReview.next.recorded')
      case 'gateway':
      case 'by_hand': {
        const sums = { net: money(plan.net), gross: money(plan.gross), charge: money(plan.charge) }
        if (plan.kind === 'gateway') {
          return plan.charge > 0 ? t('orders.returnReview.next.gatewayCharge', sums) : t('orders.returnReview.next.gateway', { amount: sums.net })
        }
        return plan.charge > 0 ? t('orders.returnReview.next.byHandCharge', sums) : t('orders.returnReview.next.byHand', { amount: sums.net })
      }
      default:
        return india ? t('orders.returnReview.issueRefund') : t('orders.returnReview.abroad.closeHint')
    }
  }

  // Build the replacementVariants map from picker selections and resubmit process.
  function confirmVariantPick() {
    if (!variantPick) return
    const map: Record<string, { variant_id: string | null; sub_variant_id: string | null }> = {}
    for (const it of variantPick) {
      const sel = pickSelections[it.order_item_id]
      if (!sel) {
        setError(t('orders.returnReview.pickEvery'))
        return
      }
      // Encoded value: "variantId|subVariantId" (subVariantId may be empty).
      const [vid, svid] = sel.split('|')
      map[it.order_item_id] = { variant_id: vid || null, sub_variant_id: svid || null }
    }
    submit('process', map)
  }

  return (
    <div className="space-y-4">
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-600 dark:text-red-400">{error}</p>}
      {variantPick && variantPick.length > 0 && canWrite && (
        <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3">
          <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">{t('orders.returnReview.chooseVariants')}</p>
          {variantPick.map((it: any) => (
            <div key={it.order_item_id} className="space-y-1">
              <p className="text-xs text-foreground-muted">
                {it.variant_name
                  ? t('orders.returnReview.goneWithOriginal', { product: String(it.product_name ?? ''), variant: String(it.variant_name) })
                  : t('orders.returnReview.gone', { product: String(it.product_name ?? '') })}
              </p>
              <AdminSelect
                sm
                value={pickSelections[it.order_item_id] || ''}
                onChange={v => setPickSelections(s => ({ ...s, [it.order_item_id]: v }))}
                placeholder={t('orders.returnReview.selectVariant')}
                className="w-full"
                options={(it.options || []).map((o: any) => ({
                  value: `${o.variant_id}|${o.sub_variant_id || ''}`,
                  label: `${o.label}${o.sku ? ` (${o.sku})` : ''}${o.stock_status ? ` — ${o.stock_status}` : ''}`,
                }))}
              />
            </div>
          ))}
          <button
            type="button"
            onClick={confirmVariantPick}
            disabled={isSubmitting}
            className="control-md h-auto py-1.5 bg-accent-500 font-medium text-white hover:bg-accent-600 disabled:opacity-50 sm:h-control sm:py-0"
          >
            {t('orders.returnReview.confirmVariants')}
          </button>
        </div>
      )}

      <Fields>
        <Field label={t('orders.returnReview.type')} value={<span className="font-medium capitalize">{typeLabels[type] ?? type}</span>} />
        <Field label={t('orders.returnReview.reason')} value={<span className="font-medium">{reasonLabels[reason] || reason}</span>} />
        <Field
          label={t('orders.returnReview.requested')}
          value={<span className="font-medium">{f.date(returnRequest.created_at, { day: 'numeric', month: 'numeric', year: 'numeric' })}</span>}
        />
        <Field label={t('orders.returnReview.status')} value={<span className="font-medium capitalize">{statusLabels[status] ?? status.replace(/_/g, ' ')}</span>} />
      </Fields>
      {unpaidPart && !(finishing && plan?.kind === 'unpaid_part') && (
        <p className="text-sm text-foreground-muted">{t.rich('orders.returnReview.unpaidPartLinked', { amount: money(unpaidPart.amount), link: toReceivables })}</p>
      )}
      {nothingPaid && <p className="text-sm text-foreground-muted">{t('orders.returnReview.nothingPaid')}</p>}

      {returnRequest.items && returnRequest.items.length > 0 && (
        <div>
          <p className="text-sm text-foreground-secondary mb-2">
            {returnRequest.type === 'replacement' ? (
              // Nothing goes back on a replacement: the goods' value, as the Replacements page gives it.
              t.rich('replacements.card.items', {
                count: returnRequest.items.length,
                amount: money(returnRequest.items.reduce((s, i) => s + parseFloat(String(i.refund_amount)), 0)),
                total: chunks => <span className="font-medium text-foreground">{chunks}</span>,
              })
            ) : (
              <>
                {t('orders.returnReview.itemsReturned')} ·{' '}
                <span className="font-medium text-foreground">
                  {refund.charge > 0 && !withdrawal
                    ? t('orders.returnReview.refundLessCharge', { gross: money(refund.gross), charge: money(refund.charge), net: money(refund.net) })
                    : t('orders.returnReview.refundTotal', { amount: money(withdrawal ? withdrawal.amount : refund.gross) })}
                </span>
              </>
            )}
          </p>
          {withdrawal && withdrawal.delivery > 0 && (
            <p className="text-sm text-foreground-muted mb-2">{t('orders.returnReview.wholeWithdrawal', { delivery: money(withdrawal.delivery) })}</p>
          )}
          <div className="divide-y divide-border-default border border-border-default rounded-lg overflow-hidden">
            {returnRequest.items.map(item => (
              <div key={item.id} className="flex items-center justify-between px-3 py-2 bg-surface text-sm">
                <div className="min-w-0">
                  <p className="font-medium text-foreground truncate" title={item.product_name ?? undefined}>{item.product_name}</p>
                  {item.variant_name && <p className="truncate text-xs text-foreground-secondary" title={item.variant_name}>{item.variant_name}</p>}
                </div>
                <div className="text-end tabular-nums flex-shrink-0 ms-4">
                  <p className="text-xs text-foreground-secondary">
                    {t('orders.returnReview.qtyPrice', { qty: String(fmtQty(item.quantity)), price: money(parseFloat(String(item.unit_price))) })}
                  </p>
                  <p className="font-medium text-foreground">{money(parseFloat(String(item.refund_amount)))}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {description && (
        <div>
          <p className="text-sm text-foreground-secondary mb-1">{t('orders.returnReview.description')}</p>
          <p className="text-sm text-foreground bg-surface rounded-lg border border-border-default px-3 py-2 break-words">
            {description}
          </p>
        </div>
      )}

      {admin_notes && (
        <div>
          <p className="text-sm text-foreground-secondary mb-1">{t('orders.returnReview.adminNotes')}</p>
          <p className="text-sm text-foreground bg-surface rounded-lg border border-border-default px-3 py-2 break-words">
            {admin_notes}
          </p>
        </div>
      )}

      {return_tracking_number && (
        <div>
          <p className="text-sm text-foreground-secondary mb-1">{t('orders.returnReview.trackingNumber')}</p>
          <p className="break-all text-sm font-mono text-foreground"><Ltr>{return_tracking_number}</Ltr></p>
        </div>
      )}

      {returnRequest.replacement_order_id && replacementOrderNumber && (
        <div>
          <p className="text-sm text-foreground-secondary mb-1">{t('orders.returnReview.replacementOrder')}</p>
          <Link
            href={ap(`/admin/orders/${returnRequest.replacement_order_id}/view`)}
            className="text-sm font-medium text-accent-500 hover:text-accent-600 underline"
          >
            #{replacementOrderNumber}
          </Link>
        </div>
      )}

      {status === 'pending_approval' && canWrite && (
        <div className="space-y-3 pt-2 border-t border-border-default">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
              {t('orders.returnReview.adminNotesHint')}
            </label>
            <AIEnrichButton
              fieldLabel="Note to the customer on their return"
              value={adminNotes}
              onChange={setAdminNotes}
              scope="returns:write"
              multiline
              context={`Shown to the customer on their ${returnRequest.type} request (reason: ${REASON_LABELS[returnRequest.reason] ?? returnRequest.reason}). Polite, brief, factual.`}
            >
              <TextArea value={adminNotes} onChange={e => setAdminNotes(e.target.value)} rows={3} placeholder={t('orders.returnReview.notesPlaceholder')} className="resize-none pe-8" />
            </AIEnrichButton>
          </div>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => submit('approve')}
              disabled={isSubmitting}
              className="control-md flex-1 justify-center bg-green-600 hover:bg-green-700 font-semibold text-white disabled:opacity-50"
            >
              {isSubmitting ? t('orders.returnReview.processing') : t('orders.returnReview.approve')}
            </button>
            <button
              type="button"
              onClick={() => submit('reject')}
              disabled={isSubmitting}
              className="control-md flex-1 justify-center bg-red-600 hover:bg-red-700 font-semibold text-white disabled:opacity-50"
            >
              {isSubmitting ? t('orders.returnReview.processing') : t('orders.returnReview.reject')}
            </button>
          </div>
        </div>
      )}

      {status === 'approved' && (
        <div className="space-y-3 pt-2 border-t border-border-default">
          <div className="pb-1">
            {returnRequest.rvp_awb_number ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2 rounded-lg border border-border-default bg-surface px-3 py-2 text-sm">
                  {/* i18n-ignore */}
                  <span className="text-foreground-secondary">RVP AWB:</span>
                  <span className="min-w-0 break-all font-mono font-medium text-foreground"><Ltr>{returnRequest.rvp_awb_number}</Ltr></span>
                </div>
                {canWrite && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                      {t('orders.returnReview.reverseCharge')}
                    </label>
                    <div className="flex items-stretch gap-2">
                      <NumberInput min="0" step="0.01" value={rvpCharge} onChange={e => setRvpCharge(e.target.value)} placeholder={t('orders.returnReview.chargeExample')} className="min-w-0 flex-1" />
                      <button
                        type="button"
                        onClick={handleSaveRvpCharge}
                        disabled={rvpChargeSaving}
                        className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50"
                      >
                        {rvpChargeSaving ? tc('status.saving') : t('orders.returnReview.saveCharge')}
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-foreground-muted">
                      {t('orders.returnReview.walletNote')}
                    </p>
                    {rvpChargeError && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{rvpChargeError}</p>}
                  </div>
                )}
              </div>
            ) : canWrite && india ? (
              <div className="flex flex-wrap items-stretch gap-2 sm:flex-nowrap">
                <button
                  type="button"
                  onClick={handleCreateRVP}
                  disabled={isSubmitting}
                  className="control-md flex-1 basis-full justify-center sm:basis-0 bg-accent-500 hover:bg-accent-600 font-semibold text-white disabled:opacity-50"
                >
                  {isSubmitting ? t('orders.returnReview.creating') : t('orders.returnReview.createRvp')}
                </button>
                {warehouses.length > 0 && (
                  <div className="w-full shrink-0 sm:w-44" title={t('orders.returnReview.warehouseTitle')}>
                    <AdminSelect value={pickupLocation} onChange={setPickupLocation} options={warehouses} />
                  </div>
                )}
              </div>
            ) : null}
          </div>
          {canWrite && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-foreground-secondary">
                  {t('orders.returnReview.trackingOptional')}
                </label>
                <TextInput value={returnTrackingNumber} onChange={e => setReturnTrackingNumber(e.target.value)} placeholder={t('orders.returnReview.trackingExample')} />
              </div>
              <button
                type="button"
                onClick={() => submit('mark_received')}
                disabled={isSubmitting}
                className="control-md w-full justify-center bg-accent-500 hover:bg-accent-600 font-semibold text-white disabled:opacity-50"
              >
                {isSubmitting ? t('orders.returnReview.processing') : t('orders.returnReview.markReceived')}
              </button>
            </>
          )}
        </div>
      )}

      {status === 'received' && (
        <div className="pt-2 border-t border-border-default space-y-4">
          {returnRequest.valuation_status !== 'approved' ? (
            <div className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0 text-amber-600" />
              <div>
                <p className="text-sm font-medium text-foreground">{t('orders.returnReview.valuationPending')}</p>
                <p className="mt-0.5 text-xs text-foreground-muted">
                  {t.rich(type === 'refund' ? 'orders.returnReview.valuationRefund' : 'orders.returnReview.valuationReplacement', {
                    strong: chunks => <strong>{chunks}</strong>,
                  })}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 rounded-lg border border-green-500/40 bg-green-500/5 px-3 py-2 text-sm">
                <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-green-600" />
                <span className="text-foreground">
                  {t('orders.returnReview.valuationComplete')}{' '}
                  <strong className="capitalize">{conditionLabels[returnRequest.valuation_condition ?? ''] ?? returnRequest.valuation_condition}</strong>
                  {returnRequest.valuation_condition !== 'good' && (
                    <span className="text-red-600 dark:text-red-400 ms-1">{t('orders.returnReview.noRestock')}</span>
                  )}
                </span>
              </div>
              <div>
                <p className="text-sm text-foreground-secondary mb-3">{nextStep()}</p>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => submit('process')}
                    disabled={isSubmitting}
                    className="control-md w-full justify-center bg-accent-500 hover:bg-accent-600 font-semibold text-white disabled:opacity-50"
                  >
                    {isSubmitting
                      ? t('orders.returnReview.processing')
                      : type !== 'refund'
                        ? t('orders.returnReview.createReplacement')
                        : india ? t('orders.returnReview.processRefund') : t('orders.returnReview.abroad.close')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

'use client'

import { useState, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import AdminSelect from '@/components/admin/AdminSelect'
import BatchPickerModal, { BatchPickerItem, BatchAssignment } from '@/components/admin/BatchPickerModal'
import SerialEntryModal, { SerialItem, SerialAssignment } from '@/components/admin/SerialEntryModal'
import Toggle from '@/components/ui/Toggle'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useActionToast } from '@/components/admin/kit/toast'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { PAYMENT_ALLOWED_FOR_STATUS } from '@/lib/orders/status-flow'
import { PaidDialog, type Paid } from '@admin/app/(admin)/admin/financial/_components/MarkPaidDialog'

interface UpdateOrderStatusProps {
  orderId: string
  currentStatus: string
  currentPaymentStatus: string
  canOverride?: boolean
  inventoryValidationEnabled?: boolean
  /** The order in the window that asks how and when it was paid: its number, customer and amount, and its payment_mode. */
  about?: string
  terms?: string | null
}

const VALID_STATUS_TRANSITIONS: Record<string, string[]> = {
  pending: ['confirmed', 'cancel_requested', 'cancelled'],
  confirmed: ['processing', 'cancel_requested', 'cancelled'],
  processing: ['shipped', 'cancel_requested'],
  shipped: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered'],
  delivered: [],
  granted: [],
  cancel_requested: ['cancelled', 'cancel_rejected'],
  cancel_rejected: ['processing'],
  cancelled: [],
  // The customer asks again; staff only take the payment.
  return_rejected: [],
}

const VALID_PAYMENT_TRANSITIONS: Record<string, string[]> = {
  pending: ['paid', 'failed'],
  unpaid: ['paid', 'failed'],
  partial: ['paid'],
  paid: ['refunded'],
  failed: ['paid', 'pending'],
  refunded: [],
  cod_pending: ['cod_collected', 'failed'],
  cod_collected: ['paid', 'refunded'],
}

// Values only; labels are translated in the component.
const ALL_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'granted', 'cancel_requested', 'cancel_rejected', 'cancelled']

const ALL_PAYMENT_STATUSES = ['pending', 'unpaid', 'paid', 'failed', 'refunded', 'cod_pending', 'cod_collected']

// The form never picks these by itself: each says money came in or went back.
const MONEY_MOVED = ['paid', 'cod_collected', 'refunded']

// Reachable only by override — the normal flow never offers these, but a super admin
// correcting a mis-set order needs them selectable.
const OVERRIDE_ONLY_STATUSES = ['return_requested', 'return_approved', 'return_received', 'return_rejected', 'returned']

const MIN_REASON = 10

export default function UpdateOrderStatus({
  orderId,
  currentStatus,
  currentPaymentStatus,
  canOverride = false,
  inventoryValidationEnabled = true,
  about = '',
  terms,
}: UpdateOrderStatusProps) {
  const t = useTranslations('admin.commerce')
  const statusLabels: Record<string, string> = {
    pending: t('orders.update.status.pending'),
    confirmed: t('orders.update.status.confirmed'),
    processing: t('orders.update.status.processing'),
    shipped: t('orders.update.status.shipped'),
    out_for_delivery: t('orders.update.status.outForDelivery'),
    delivered: t('orders.update.status.delivered'),
    granted: t('orders.update.status.granted'),
    cancel_requested: t('orders.update.status.cancelRequested'),
    cancel_rejected: t('orders.update.status.cancelRejected'),
    cancelled: t('orders.update.status.cancelled'),
    return_requested: t('orders.update.status.returnRequested'),
    return_approved: t('orders.update.status.returnApproved'),
    return_received: t('orders.update.status.returnReceived'),
    return_rejected: t('orders.update.status.returnRejected'),
    returned: t('orders.update.status.returned'),
  }
  const paymentLabels: Record<string, string> = {
    pending: t('orders.update.payment.pending'),
    unpaid: t('orders.update.payment.unpaid'),
    partial: t('orders.paymentStatus.partial'),
    paid: t('orders.update.payment.paid'),
    failed: t('orders.update.payment.failed'),
    refunded: t('orders.update.payment.refunded'),
    cod_pending: t('orders.update.payment.codPending'),
    cod_collected: t('orders.update.payment.codCollected'),
  }
  const toStatusOption = (value: string) => ({ value, label: statusLabels[value] })
  const toPaymentOption = (value: string) => ({ value, label: paymentLabels[value] })
  const inWords = (payment: string, order: string) => ({ payment: paymentLabels[payment] ?? payment, order: statusLabels[order] ?? order })
  const [status, setStatus] = useState(currentStatus)
  const [paymentStatus, setPaymentStatus] = useState(currentPaymentStatus)
  // A refresh brings the order's statuses; a pick the admin changed stays.
  const [seen, setSeen] = useState({ status: currentStatus, payment: currentPaymentStatus })
  if (seen.status !== currentStatus || seen.payment !== currentPaymentStatus) {
    setSeen({ status: currentStatus, payment: currentPaymentStatus })
    if (status === seen.status) setStatus(currentStatus)
    if (paymentStatus === seen.payment) setPaymentStatus(currentPaymentStatus)
  }
  const [isUpdating, setIsUpdating] = useState(false)
  const toast = useActionToast()
  // Validation shown under the fields; action responses go to toasts.
  const [error, setError] = useState<string | null>(null)
  const [paymentAutoResetNote, setPaymentAutoResetNote] = useState<string | null>(null)
  const [batchPickerItems, setBatchPickerItems] = useState<BatchPickerItem[] | null>(null)
  const [serialPickerItems, setSerialPickerItems] = useState<SerialItem[] | null>(null)
  const [pendingBatchAssignments, setPendingBatchAssignments] = useState<BatchAssignment[] | null>(null)
  const [pendingPaymentStatus, setPendingPaymentStatus] = useState<string | null>(null)
  const [asksPaid, setAsksPaid] = useState(false)
  const paid = useRef<Paid | null>(null)
  const router = useRouter()

  const [overrideMode, setOverrideMode] = useState(false)
  const [overrideReason, setOverrideReason] = useState('')
  const canWrite = useCanWrite('orders:write')
  const india = useStoreIsIndia()

  const allowedStatuses = [currentStatus, ...(VALID_STATUS_TRANSITIONS[currentStatus] ?? [])]
  const allowedPaymentStatuses = [currentPaymentStatus, ...(VALID_PAYMENT_TRANSITIONS[currentPaymentStatus] ?? [])]

  const statusOptions = (overrideMode ? [...ALL_STATUSES, ...OVERRIDE_ONLY_STATUSES] : [...ALL_STATUSES, ...OVERRIDE_ONLY_STATUSES].filter(s => allowedStatuses.includes(s))).map(toStatusOption)
  const allowedForStatus = PAYMENT_ALLOWED_FOR_STATUS[status] ?? []
  // "Partially paid" comes with a recorded payment: shown where the order has it, never offered.
  const paymentStatuses = currentPaymentStatus === 'partial' ? ['partial', ...ALL_PAYMENT_STATUSES] : ALL_PAYMENT_STATUSES
  const paymentOptions = (
    overrideMode
      ? // Cash on delivery exists in India only.
        paymentStatuses.filter(s => india || !s.startsWith('cod_') || s === currentPaymentStatus)
      : // A choice the order status no longer fits stays listed; the line under the fields says why.
        paymentStatuses.filter(s => s === paymentStatus || (allowedPaymentStatuses.includes(s) && allowedForStatus.includes(s)))
  ).map(toPaymentOption)

  useEffect(() => {
    if (overrideMode) {
      setPaymentAutoResetNote(null)
      return
    }
    const allowed = PAYMENT_ALLOWED_FOR_STATUS[status] ?? []
    if (!allowed.includes(paymentStatus)) {
      // Nothing that says money moved, so one press books none; the courier takes a COD order's cash at the door.
      const firstValid = allowedPaymentStatuses.find(
        ps => allowed.includes(ps) && (!MONEY_MOVED.includes(ps) || (ps === 'cod_collected' && paymentStatus === 'cod_pending' && status === 'delivered'))
      )
      if (firstValid) {
        setPaymentStatus(firstValid)
        setPaymentAutoResetNote(t('orders.update.autoReset', inWords(firstValid, status)))
      }
    } else {
      setPaymentAutoResetNote(null)
    }
  }, [status, overrideMode])

  const crossFieldError =
    !overrideMode && !(PAYMENT_ALLOWED_FOR_STATUS[status] ?? []).includes(paymentStatus)
      ? t('orders.update.crossField', inWords(paymentStatus, status))
      : null

  const reasonTooShort = overrideMode && overrideReason.trim().length < MIN_REASON

  async function handleUpdate() {
    if (crossFieldError) {
      setError(crossFieldError)
      return
    }
    if (reasonTooShort) {
      setError(t('orders.update.reasonTooShort', { min: MIN_REASON }))
      return
    }

    paid.current = null
    // Finance counts the money by the way and on the day staff name. After a refund the order still knows both.
    if (paymentStatus === 'paid' && !['paid', 'refunded'].includes(currentPaymentStatus)) {
      setAsksPaid(true)
      return
    }
    await pickAndSubmit()
  }

  async function pickAndSubmit() {
    // Batch/serial assignment is part of the normal fulfilment path. An override is a
    // correction of record, so it writes the status straight through without prompting.
    // Skipped entirely when inventory validation is off (e.g. basic plan) — there is no
    // stock to reconcile, and the server won't validate or decrement either.
    if (inventoryValidationEnabled && !overrideMode && status === 'processing' && currentStatus !== 'processing') {
      setIsUpdating(true)
      setError(null)
      try {
        const res = await fetch(`/api/admin/inventory/batches/available?order_id=${orderId}`)
        if (!res.ok) throw new Error(t('orders.update.batchLoadFailed'))
        const data = await res.json()
        const hasBatchItems = data.items && data.items.length > 0
        const hasSerialItems = data.serialized_items && data.serialized_items.length > 0
        if (hasBatchItems || hasSerialItems) {
          setPendingPaymentStatus(paymentStatus)
          if (hasSerialItems) setSerialPickerItems(data.serialized_items)
          if (hasBatchItems) {
            setBatchPickerItems(data.items)
          } else {
            // Only serialized — go straight to serial entry (batch picker skipped)
          }
          setIsUpdating(false)
          return
        }
      } catch (err: any) {
        toast.error(err.message || t('orders.update.batchCheckFailed'))
        setIsUpdating(false)
        return
      }
      setIsUpdating(false)
    }

    await submitUpdate(null)
  }

  async function submitUpdate(
    batchAssignments: BatchAssignment[] | null,
    serialAssignments?: SerialAssignment[] | null
  ) {
    setIsUpdating(true)
    setError(null)

    try {
      const payment = pendingPaymentStatus ?? paymentStatus
      // An unchanged payment isn't sent: sent back, it could undo one that came in since the page loaded.
      const body: Record<string, any> = { status, ...(payment !== currentPaymentStatus ? { payment_status: payment, ...paid.current } : {}) }
      if (overrideMode) {
        body.override = true
        body.override_reason = overrideReason.trim()
      }
      if (batchAssignments && batchAssignments.length > 0) {
        body.batch_assignments = batchAssignments
      }
      if (serialAssignments && serialAssignments.length > 0) {
        body.serial_assignments = serialAssignments
      }

      const response = await fetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || t('orders.update.failed'))
      }

      const data = await response.json()

      const statusSent = !!data.notifications?.statusEmailSent
      const paymentSent = !!data.notifications?.paymentEmailSent
      toast.success(
        statusSent && paymentSent
          ? t('orders.update.updatedBothEmails')
          : statusSent
            ? t('orders.update.updatedStatusEmail')
            : paymentSent
              ? t('orders.update.updatedPaymentEmail')
              : t('orders.update.updated')
      )
      // Site Controls › Create the shipment automatically.
      if (data.shipment?.awb) toast.success(t('orders.update.shipmentCreated', { awb: data.shipment.awb }))
      else if (data.shipment?.error) toast.error(t('orders.update.shipmentNotCreated', { error: String(data.shipment.error) }))
      setPaymentAutoResetNote(null)
      setPendingPaymentStatus(null)
      router.refresh()
    } catch (err: any) {
      toast.error(err.message || t('orders.update.failedRetry'))
    } finally {
      setIsUpdating(false)
    }
  }

  const hasChanges = status !== currentStatus || paymentStatus !== currentPaymentStatus

  const isTerminal =
    VALID_STATUS_TRANSITIONS[currentStatus]?.length === 0 &&
    VALID_PAYMENT_TRANSITIONS[currentPaymentStatus]?.length === 0

  if (!canWrite) {
    return <p className="text-sm text-foreground-muted">{t('orders.update.noPermission')}</p>
  }

  if (isTerminal && !canOverride) {
    return <p className="text-sm text-foreground-muted">{t('orders.update.terminal')}</p>
  }

  if (isTerminal && !overrideMode) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-foreground-muted">{t('orders.update.terminalNormalFlow')}</p>
        <button
          type="button"
          onClick={() => setOverrideMode(true)}
          className="text-sm font-medium text-amber-700 underline underline-offset-4 hover:text-amber-600 dark:text-amber-400"
        >
          {t('orders.update.overrideStatus')}
        </button>
      </div>
    )
  }

  return (
    <>
      {asksPaid && (
        <PaidDialog
          about={about}
          terms={terms}
          onClose={() => setAsksPaid(false)}
          onSave={said => {
            paid.current = said
            setAsksPaid(false)
            void pickAndSubmit()
          }}
        />
      )}

      {batchPickerItems && (
        <BatchPickerModal
          items={batchPickerItems}
          onConfirm={assignments => {
            setBatchPickerItems(null)
            if (serialPickerItems) {
              // Chain: batch done → now collect serials
              setPendingBatchAssignments(assignments)
            } else {
              submitUpdate(assignments)
            }
          }}
          onCancel={() => {
            setBatchPickerItems(null)
            setPendingPaymentStatus(null)
            setPendingBatchAssignments(null)
            setIsUpdating(false)
          }}
        />
      )}

      {serialPickerItems && !batchPickerItems && (
        <SerialEntryModal
          items={serialPickerItems}
          onConfirm={assignments => {
            setSerialPickerItems(null)
            submitUpdate(pendingBatchAssignments, assignments)
          }}
          onCancel={() => {
            setSerialPickerItems(null)
            setPendingPaymentStatus(null)
            setPendingBatchAssignments(null)
            setIsUpdating(false)
          }}
        />
      )}

      <div className="space-y-4">
        {error && <p className="[overflow-wrap:anywhere] text-sm text-red-600 dark:text-red-400">{error}</p>}

        {paymentAutoResetNote && (
          <div className="rounded-lg border border-blue-500/40 bg-blue-500/5 px-4 py-3 text-sm text-foreground">{paymentAutoResetNote}</div>
        )}

        {canOverride && (
          <div className="flex items-start justify-between gap-4 rounded-lg border border-amber-500/40 bg-amber-500/5 px-4 py-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-amber-600 dark:text-amber-400">{t('orders.update.override')}</div>
              <p className="mt-0.5 text-xs text-foreground-muted">{t('orders.update.overrideHint')}</p>
            </div>
            <div className="shrink-0 pt-0.5">
              <Toggle
                ariaLabel={t('orders.update.override')}
                checked={overrideMode}
                onChange={on => {
                  setOverrideMode(on)
                  setError(null)
                  setPaymentAutoResetNote(null)
                }}
              />
            </div>
          </div>
        )}

        {overrideMode && (
          <div className="space-y-1">
            <label className="block text-xs font-medium text-foreground-secondary">
              {t('orders.update.reason')} <span className="text-red-500">*</span>
            </label>
            <textarea
              value={overrideReason}
              onChange={e => {
                setOverrideReason(e.target.value)
                setError(null)
              }}
              rows={2}
              placeholder={t('orders.update.reasonPlaceholder')}
              className="field-md w-full resize-none border border-border-secondary bg-surface py-2 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            />
            <p className="text-xs text-foreground-muted">
              {t('orders.update.minimum', { count: overrideReason.trim().length, min: MIN_REASON })}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <AdminSelect
            id="status"
            label={t('orders.update.orderStatus')}
            value={status}
            onChange={val => {
              setStatus(val)
              setError(null)
            }}
            options={statusOptions}
          />

          <AdminSelect
            id="payment_status"
            label={t('orders.update.paymentStatus')}
            value={paymentStatus}
            onChange={val => {
              setPaymentStatus(val)
              setError(null)
              setPaymentAutoResetNote(null)
            }}
            options={paymentOptions}
          />
        </div>

        {crossFieldError && <p className="text-sm text-red-600 dark:text-red-400">{crossFieldError}</p>}

        <button
          type="button"
          onClick={handleUpdate}
          disabled={isUpdating || !hasChanges || !!crossFieldError || reasonTooShort}
          className={`control-md w-full justify-center font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto ${
            overrideMode ? 'bg-amber-600 hover:bg-amber-700' : 'bg-accent-500 hover:bg-accent-600'
          }`}
        >
          {isUpdating ? t('orders.update.updating') : overrideMode ? t('orders.update.overrideOrder') : t('orders.update.update')}
        </button>
      </div>
    </>
  )
}

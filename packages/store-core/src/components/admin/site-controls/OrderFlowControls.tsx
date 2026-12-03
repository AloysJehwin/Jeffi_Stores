'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import Toggle from '@/components/ui/Toggle'
import AdminSelect from '@/components/admin/AdminSelect'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'

// Site Controls › Orders: where a placed order starts, stock validation and the automatic AWB. Orders that go
// straight to processing with stock validation on need every product's storefront stock to follow its units
// (products.inventory_sync), so entering that mode warns first and the save switches stock sync on for all of them.

type Status = 'pending' | 'confirmed' | 'processing'

const STATUS_OPTIONS: { value: Status; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
]

const STATUS_HINT: Record<Status, string> = {
  pending: 'Paid and cash-on-delivery orders wait for you to confirm them.',
  confirmed: 'Orders confirm on payment or COD; you move them to processing, which checks and deducts stock.',
  processing: 'Orders move to processing by themselves once confirmed.',
}

async function save(key: string, value: string): Promise<{ ok: boolean; error?: string; switched?: number }> {
  const res = await fetch('/api/admin/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ key, value }),
  })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, error: data?.error, switched: data?.stockSync?.switched }
}

export default function OrderFlowControls({
  initialStatus,
  initialValidation,
  validationLocked,
  validationLockedHint,
  initialAutoAwb,
  withoutSync,
}: {
  initialStatus: Status
  initialValidation: boolean
  validationLocked: boolean
  validationLockedHint?: string
  initialAutoAwb: boolean
  /** Physical products with stock sync off. */
  withoutSync: number
}) {
  const router = useRouter()
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('settings:write')
  const [status, setStatus] = useState<Status>(initialStatus)
  const [validation, setValidation] = useState(initialValidation)
  const [autoAwb, setAutoAwb] = useState(initialAutoAwb)
  const [busy, setBusy] = useState<string | null>(null)

  const strict = status === 'processing' && validation

  /** Entering "processing with stock validation" with products not yet synced: say what will happen first. */
  async function confirmStockSync(next: { status: Status; validation: boolean }): Promise<boolean> {
    if (!(next.status === 'processing' && next.validation) || strict || withoutSync === 0) return true
    return confirm({
      title: 'Switch on stock sync for every product?',
      message: `Orders will move to processing on their own and their stock is deducted at once, so the storefront has to show real stock. Stock sync will be switched on for the ${withoutSync} product${withoutSync === 1 ? '' : 's'} that have it off: their In stock / Out of stock label will follow their units, and checkout will refuse more than is in stock.`,
      confirmLabel: 'Switch on and save',
    })
  }

  async function apply(key: string, value: string, label: string, revert: () => void) {
    setBusy(key)
    const r = await save(key, value)
    setBusy(null)
    if (!r.ok) {
      revert()
      showToast(r.error || 'Failed to save', 'error')
      return
    }
    showToast(r.switched ? `${label} saved. Stock sync switched on for ${r.switched} product${r.switched === 1 ? '' : 's'}.` : `${label} saved`, 'success')
    router.refresh()
  }

  async function onStatus(next: string) {
    const prev = status
    const s = next as Status
    if (!(await confirmStockSync({ status: s, validation }))) return
    setStatus(s)
    await apply('order_default_status', s, 'Status of a new order', () => setStatus(prev))
  }

  async function onValidation(next: boolean) {
    if (validationLocked) return
    if (!(await confirmStockSync({ status, validation: next }))) return
    setValidation(next)
    await apply('feature_inventory_validation_enabled', next ? 'true' : 'false', 'Stock validation', () => setValidation(!next))
  }

  async function onAutoAwb(next: boolean) {
    setAutoAwb(next)
    await apply('feature_auto_awb_enabled', next ? 'true' : 'false', 'Automatic shipment', () => setAutoAwb(!next))
  }

  async function syncAll() {
    setBusy('sync')
    const res = await fetch('/api/admin/settings/stock-sync', { method: 'POST', credentials: 'include' }).catch(() => null)
    const data = await res?.json().catch(() => ({}))
    setBusy(null)
    if (!res?.ok) return showToast(data?.error || 'Could not switch on stock sync', 'error')
    showToast(`Stock sync switched on for ${data.switched} product${data.switched === 1 ? '' : 's'}.`, 'success')
    router.refresh()
  }

  const row = `flex items-center justify-between gap-3 p-4 bg-surface-secondary rounded-lg border border-border-default ${!canWrite ? 'opacity-60' : ''}`
  const title = 'text-sm font-semibold text-foreground'
  const hint = 'text-xs text-foreground-muted mt-0.5'

  return (
    <div className="space-y-3">
      <div className={row}>
        <div className="min-w-0">
          <p className={title}>Status of a new order</p>
          <p className={hint}>{STATUS_HINT[status]}</p>
        </div>
        <AdminSelect className="shrink-0" value={status} options={STATUS_OPTIONS} onChange={onStatus} disabled={!!busy || !canWrite} sm ariaLabel="Status of a new order" />
      </div>

      <div className={`${row} ${validationLocked ? 'opacity-60' : ''}`}>
        <div className="min-w-0">
          <p className={title}>Stock validation</p>
          <p className={hint}>
            {validationLocked && validationLockedHint
              ? validationLockedHint
              : 'Moving an order to processing checks and deducts its stock. Offline orders with too little stock are saved as drafts.'}
          </p>
        </div>
        <Toggle checked={validation} onChange={onValidation} disabled={!!busy || validationLocked || !canWrite} />
      </div>

      <div className={row}>
        <div className="min-w-0">
          <p className={title}>Create the shipment automatically</p>
          <p className={hint}>When an order reaches processing, register it with Delhivery (AWB) from the default pickup location. If that fails, the order stays in processing and you get a task.</p>
        </div>
        <Toggle checked={autoAwb} onChange={onAutoAwb} disabled={!!busy || !canWrite} />
      </div>

      {status === 'processing' && (
        <div
          className={`flex items-start gap-3 rounded-lg border p-4 text-sm ${
            !validation || withoutSync === 0 ? 'border-border-default bg-surface-elevated' : 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20'
          }`}
        >
          {!validation ? (
            <p className="text-foreground-secondary">Stock validation is off, so orders move to processing without a stock check, and nothing is deducted. Each product&apos;s own stock sync setting decides what the storefront shows.</p>
          ) : withoutSync === 0 ? (
            <>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />
              <p className="text-foreground-secondary">Stock sync is on for every product: the storefront shows real stock, checkout refuses more than is in stock and each order&apos;s stock is deducted when it is placed.</p>
            </>
          ) : (
            <>
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-foreground">
                  {withoutSync} product{withoutSync === 1 ? ' has' : 's have'} stock sync off, so the storefront may show them in stock when they aren&apos;t. Orders for them can stay confirmed with a task when stock runs short.
                </p>
                {canWrite && (
                  <button
                    type="button"
                    onClick={syncAll}
                    disabled={!!busy}
                    className="h-control-sm max-md:h-11 whitespace-nowrap rounded-lg bg-accent-500 px-3 text-xs font-semibold text-white hover:bg-accent-600 disabled:opacity-60"
                  >
                    {busy === 'sync' ? 'Switching on…' : 'Switch on for every product'}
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

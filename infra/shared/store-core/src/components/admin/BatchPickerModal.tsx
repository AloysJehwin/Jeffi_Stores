'use client'

import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { ScanBarcode } from 'lucide-react'
import { CameraScanDialog } from '@/components/admin/scan/CameraScanner'
import { productLabel } from '@/lib/catalog/product-label'
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner'
import { useIsMobile } from '@/hooks/useIsMobile'
import { parseLabelUrl } from '@/lib/admin/scan-code'

export interface BatchOption {
  id: string
  lot_number: string | null
  manufacture_date: string | null
  expiry_date: string | null
  quantity_remaining: number
  location: string | null
}

export interface BatchPickerItem {
  order_item_id: string
  product_name: string
  variant_name: string | null
  /** BASE units to allocate across batches. */
  required_qty: number
  /** Base units per serial slot, for a product that is both perishable and
   *  serialized: the serial count is the allocated base total / qty_step. */
  qty_step?: number
  already_assigned: boolean
  batches: BatchOption[]
}

export interface BatchAssignment {
  order_item_id: string
  batch_id: string
  qty: number
}

interface Props {
  items: BatchPickerItem[]
  onConfirm: (assignments: BatchAssignment[]) => void
  onCancel: () => void
}

export function expiryColor(expiryDate: string | null): string {
  if (!expiryDate) return 'text-foreground-muted'
  const days = Math.round((new Date(expiryDate).getTime() - Date.now()) / 86400000)
  if (days < 0) return 'text-red-500 font-semibold'
  if (days <= 7) return 'text-orange-500 font-semibold'
  if (days <= 30) return 'text-yellow-600 font-semibold'
  return 'text-green-600'
}

// Per-item state: map of batch_id → qty allocated from that batch
export type ItemSelections = Record<string, number>

export function initSelections(item: BatchPickerItem): ItemSelections {
  const sel: ItemSelections = {}
  let remaining = item.required_qty
  for (const b of item.batches) {
    if (remaining <= 0) break
    const take = Math.min(b.quantity_remaining, remaining)
    if (take > 0) {
      sel[b.id] = take
      remaining -= take
    }
  }
  return sel
}

export default function BatchPickerModal({ items, onConfirm, onCancel }: Props) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const [selections, setSelections] = useState<Record<string, ItemSelections>>(() => {
    const init: Record<string, ItemSelections> = {}
    for (const item of items) {
      if (!item.already_assigned) init[item.order_item_id] = initSelections(item)
    }
    return init
  })

  const itemsNeedingSelection = items.filter(i => !i.already_assigned && i.batches.length > 0)
  const itemsWithNoBatches = items.filter(i => !i.already_assigned && i.batches.length === 0)

  function getAllocated(itemId: string) {
    return Object.values(selections[itemId] ?? {}).reduce((s, q) => s + q, 0)
  }

  function setQty(itemId: string, batchId: string, val: number, maxAvail: number) {
    setSelections(s => {
      const prev = { ...s[itemId] }
      if (val <= 0) {
        delete prev[batchId]
      } else {
        prev[batchId] = Math.min(val, maxAvail)
      }
      return { ...s, [itemId]: prev }
    })
  }

  function toggleBatch(itemId: string, batchId: string, maxAvail: number, required: number) {
    setSelections(s => {
      const prev = { ...(s[itemId] ?? {}) }
      if (prev[batchId]) {
        delete prev[batchId]
      } else {
        const alreadyAllocated = Object.values(prev).reduce((a, b) => a + b, 0)
        const still_needed = Math.max(0, required - alreadyAllocated)
        prev[batchId] = Math.min(maxAvail, still_needed > 0 ? still_needed : required)
      }
      return { ...s, [itemId]: prev }
    })
  }

  const [scanMsg, setScanMsg] = useState<{ text: string; kind: 'ok' | 'err' | 'info' } | null>(null)
  // Default OFF: click-select by default; toggle Scan on for a hardware scanner.
  const [scanEnabled, setScanEnabled] = useState(false)
  const isMobile = useIsMobile()
  const [cameraOpen, setCameraOpen] = useState(false)

  // Select (add-only) a specific batch on a specific item from a scan.
  function selectBatchOn(item: BatchPickerItem, batch: BatchOption) {
    if (selections[item.order_item_id]?.[batch.id]) {
      setScanMsg({ text: t('batchPicker.alreadySelected', { lot: batch.lot_number || batch.id.slice(0, 6) }), kind: 'info' })
      return
    }
    toggleBatch(item.order_item_id, batch.id, batch.quantity_remaining, item.required_qty)
    setScanMsg({ text: t('batchPicker.selected', { product: productLabel(item), lot: batch.lot_number || batch.id.slice(0, 6) }), kind: 'ok' })
  }

  // Scan-to-select, dynamic by product tracking type:
  //  • Batch/perishable-only products have no serials → operator scans the LOT label;
  //    match a batch by lot_number locally.
  //  • Serialized / both products → operator scans a UNIT's serial; resolve it and
  //    select the batch it belongs to (serial.batch_id).
  // Resolves to null once a batch is selected, else to why not (the camera stays open on that).
  async function handleBatchScan(code: string): Promise<string | null> {
    const c = code.trim()
    if (!c) return null
    // (a) local match across all items needing selection: lot number, or the BATCH:<id> a batch label's QR holds
    for (const item of itemsNeedingSelection) {
      const b = item.batches.find(x => (x.lot_number || '').toLowerCase() === c.toLowerCase() || c === `BATCH:${x.id}`)
      if (b) {
        selectBatchOn(item, b)
        return null
      }
    }
    // (b) fall back to resolve: a scanned serial → its batch_id
    try {
      const res = await fetch('/api/admin/scan/resolve', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: c }),
      })
      const data = await res.json().catch(() => ({}))
      if (data?.kind === 'serial' && data.serial?.batch_id) {
        for (const item of itemsNeedingSelection) {
          const b = item.batches.find(x => x.id === data.serial.batch_id)
          if (b) {
            selectBatchOn(item, b)
            return null
          }
        }
      }
    } catch {
      /* ignore lookup failure */
    }
    const message = t('batchPicker.noMatch', { code: c })
    setScanMsg({ text: message, kind: 'err' })
    return message
  }

  async function addFromCamera(code: string) {
    // A product QR names no batch.
    if (parseLabelUrl(code.trim())) return t('batchPicker.productCode')
    return handleBatchScan(code)
  }

  // captureInInputs: true — a focused checkbox/qty input would otherwise cause the
  // hook to drop the scan burst. Only active in scanner mode.
  useBarcodeScanner({ onScan: handleBatchScan, enabled: scanEnabled, captureInInputs: true })

  useEffect(() => {
    if (!scanMsg) return
    const timer = setTimeout(() => setScanMsg(null), 2200)
    return () => clearTimeout(timer)
  }, [scanMsg])

  function handleConfirm() {
    const assignments: BatchAssignment[] = []
    for (const [order_item_id, batchQtys] of Object.entries(selections)) {
      for (const [batch_id, qty] of Object.entries(batchQtys)) {
        if (qty > 0) assignments.push({ order_item_id, batch_id, qty })
      }
    }
    onConfirm(assignments)
  }

  const canConfirm =
    itemsWithNoBatches.length === 0 &&
    itemsNeedingSelection.every(item => {
      const allocated = getAllocated(item.order_item_id)
      return allocated >= item.required_qty
    })

  return (
    <div className="fixed inset-0 z-[500] flex items-center justify-center bg-black/50 p-4">
      <div className="bg-surface-elevated rounded-xl shadow-xl border border-border-default w-full max-w-4xl max-h-[90vh] flex flex-col">
        <div className="px-4 sm:px-6 py-4 border-b border-border-default flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-foreground">{t('batchPicker.title')}</h2>
            <p className="text-sm text-foreground-muted mt-0.5">
              {t('batchPicker.intro')}
            </p>
          </div>
          <div className={`flex items-center gap-3 ${scanMsg ? 'min-w-0' : 'shrink-0'}`}>
            {scanMsg ? (
              <span
                className={`min-w-0 break-words text-xs font-medium px-2 py-1 rounded ${
                  scanMsg.kind === 'ok'
                    ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                    : scanMsg.kind === 'err'
                      ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                      : 'bg-secondary-100 text-secondary-700 dark:bg-secondary-900/30 dark:text-secondary-400'
                }`}
              >
                {scanMsg.text}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setScanEnabled(v => !v)}
                title={
                  scanEnabled
                    ? t('batchPicker.scannerOnTitle')
                    : t('batchPicker.scannerOffTitle')
                }
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border transition-colors max-md:relative max-md:hit-44 ${
                  scanEnabled
                    ? 'border-secondary-500 bg-secondary-50 dark:bg-secondary-900/20 text-secondary-700 dark:text-secondary-400'
                    : 'border-border-default text-foreground-muted hover:bg-surface-secondary'
                }`}
              >
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 5v14M8 5v14M12 5v14M16 5v14M20 5v14"
                  />
                </svg>
                {scanEnabled ? t('batchPicker.scanOn') : t('batchPicker.scanOff')}
              </button>
            )}
            <button
              onClick={onCancel}
              aria-label={tc('actions.close')}
              className="text-foreground-muted hover:text-foreground transition-colors text-xl leading-none max-md:relative max-md:hit-44"
            >
              ×
            </button>
          </div>
        </div>

        <div className="overflow-y-auto flex-1 px-4 sm:px-6 py-4 space-y-6 max-md:space-y-4">
          {isMobile && itemsNeedingSelection.length > 0 && (
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="flex h-11 max-md:h-control w-full items-center justify-center gap-2 rounded-lg border border-accent-500 text-sm font-semibold text-accent-500"
            >
              <ScanBarcode className="h-5 w-5" aria-hidden />
              {t('batchPicker.scanWithCamera')}
            </button>
          )}
          {itemsWithNoBatches.length > 0 && (
            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-4">
              <p className="text-sm font-semibold text-red-700 dark:text-red-300 mb-1">{t('batchPicker.noBatchesFor')}</p>
              <ul className="text-sm text-red-600 dark:text-red-400 list-disc ms-4 space-y-0.5 break-words">
                {itemsWithNoBatches.map(i => (
                  <li key={i.order_item_id}>
                    {t('batchPicker.requires', {
                      name: `${i.product_name}${i.variant_name ? ` / ${i.variant_name}` : ''}`,
                      qty: i.required_qty,
                    })}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-red-500 mt-2">{t('batchPicker.receiveFirst')}</p>
            </div>
          )}

          {itemsNeedingSelection.map(item => {
            const allocated = getAllocated(item.order_item_id)
            const isFullyAllocated = allocated >= item.required_qty
            const isOver = allocated > item.required_qty
            return (
              <div key={item.order_item_id}>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-foreground text-sm">
                      {item.product_name}
                      {item.variant_name ? ` / ${item.variant_name}` : ''}
                    </p>
                    <p className="text-xs text-foreground-muted">{t('batchPicker.required', { qty: item.required_qty })}</p>
                  </div>
                  <div
                    className={`shrink-0 whitespace-nowrap tabular-nums text-sm font-semibold px-2 py-0.5 rounded ${
                      isOver
                        ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400'
                        : isFullyAllocated
                          ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                          : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                    }`}
                  >
                    {allocated} / {item.required_qty}
                  </div>
                </div>
                <div className="border border-border-default rounded-lg overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-surface border-b border-border-default">
                      <tr>
                        <th className="px-3 py-2 text-start text-xs text-foreground-muted font-medium w-8"></th>
                        <th className="px-3 py-2 text-start text-xs text-foreground-muted font-medium">{t('batchPicker.lot')}</th>
                        <th className="px-3 py-2 text-start text-xs text-foreground-muted font-medium">{t('batchPicker.expiry')}</th>
                        <th className="px-3 py-2 text-end text-xs text-foreground-muted font-medium">{t('batchPicker.available')}</th>
                        <th className="px-3 py-2 text-start text-xs text-foreground-muted font-medium">{t('batchPicker.take')}</th>
                        <th className="px-3 py-2 text-start text-xs text-foreground-muted font-medium">{t('batchPicker.location')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-default">
                      {item.batches.map((batch, idx) => {
                        const isChecked = !!selections[item.order_item_id]?.[batch.id]
                        const qty = selections[item.order_item_id]?.[batch.id] ?? 0
                        return (
                          <tr
                            key={batch.id}
                            className={`transition-colors ${isChecked ? 'bg-accent-50 dark:bg-accent-900/20' : 'hover:bg-surface cursor-pointer'}`}
                            onClick={() =>
                              toggleBatch(item.order_item_id, batch.id, batch.quantity_remaining, item.required_qty)
                            }
                          >
                            <td className="px-3 py-2.5" onClick={e => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() =>
                                  toggleBatch(item.order_item_id, batch.id, batch.quantity_remaining, item.required_qty)
                                }
                                className="accent-accent-500"
                              />
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-foreground">
                              {batch.lot_number || <span className="text-foreground-muted">—</span>}
                              {idx === 0 && (
                                <span className="ms-1.5 text-[10px] bg-accent-100 text-accent-700 dark:bg-accent-900/30 dark:text-accent-400 px-1.5 py-0.5 rounded font-medium">
                                  FIFO
                                </span>
                              )}
                            </td>
                            <td className={`px-3 py-2.5 text-xs ${expiryColor(batch.expiry_date)}`}>
                              {batch.expiry_date ? (
                                f.date(batch.expiry_date, { day: 'numeric', month: 'short', year: 'numeric' })
                              ) : (
                                <span className="text-foreground-muted">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-end text-xs text-foreground tabular-nums">
                              {batch.quantity_remaining}
                              {batch.quantity_remaining < item.required_qty && (
                                <span className="ms-1 text-orange-500 text-[10px]">{t('batchPicker.low')}</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5" onClick={e => e.stopPropagation()}>
                              {isChecked ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQty(item.order_item_id, batch.id, qty - 1, batch.quantity_remaining)
                                    }
                                    disabled={qty <= 1}
                                    aria-label={t('lineItems.decrease')}
                                    className="w-[26px] max-md:w-control h-[26px] max-md:h-control flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                                  >
                                    ‹
                                  </button>
                                  <input
                                    type="number"
                                    min={1}
                                    max={batch.quantity_remaining}
                                    value={qty}
                                    onChange={e => {
                                      const v = parseInt(e.target.value)
                                      if (!isNaN(v)) setQty(item.order_item_id, batch.id, v, batch.quantity_remaining)
                                    }}
                                    className="field-xs w-12 text-center font-medium text-foreground tabular-nums border border-border-default bg-surface focus:outline-none focus:ring-1 focus:ring-accent-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setQty(item.order_item_id, batch.id, qty + 1, batch.quantity_remaining)
                                    }
                                    disabled={qty >= batch.quantity_remaining}
                                    aria-label={t('lineItems.increase')}
                                    className="w-[26px] max-md:w-control h-[26px] max-md:h-control flex items-center justify-center rounded border border-border-default bg-surface text-foreground hover:bg-surface-elevated disabled:opacity-30 text-xs font-bold transition-colors"
                                  >
                                    ›
                                  </button>
                                </div>
                              ) : (
                                <span className="text-foreground-muted text-xs">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-foreground-muted">
                              {batch.location || <span>—</span>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                {isOver && (
                  <p className="text-xs text-orange-600 mt-1">
                    {t('batchPicker.over', { allocated, required: item.required_qty })}
                  </p>
                )}
              </div>
            )
          })}
        </div>

        <div className="px-4 sm:px-6 py-4 border-t border-border-default flex flex-wrap justify-end gap-3">
          <button
            onClick={onCancel}
            className="px-4 h-control whitespace-nowrap text-sm font-medium text-foreground border border-border-default rounded-lg hover:bg-surface transition-colors"
          >
            {tc('actions.cancel')}
          </button>
          <button
            onClick={handleConfirm}
            disabled={!canConfirm}
            className="px-4 h-control whitespace-nowrap text-sm font-medium bg-accent-500 hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg transition-colors"
          >
            {t('batchPicker.confirm')}
          </button>
        </div>
      </div>
      <CameraScanDialog open={cameraOpen} onClose={() => setCameraOpen(false)} onCode={addFromCamera} title={t('batchPicker.cameraTitle')} />
    </div>
  )
}

'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { ScanBarcode } from 'lucide-react'
import { CameraScanDialog } from '@/components/admin/scan/CameraScanner'
import { useToast } from '@/contexts/ToastContext'
import { useBarcodeScanner } from '@/hooks/useBarcodeScanner'
import { useIsMobile } from '@/hooks/useIsMobile'
import { parseLabelUrl } from '@/lib/admin/scan-code'
import { LABEL_SIZES, MM, SHEET_STOCK, type LabelSize, type LabelSpec } from '@/lib/documents/label-sizes'
import { BatchSerialPreview, CodesToggle, previewActionUrl } from '@/components/admin/label-preview'
import type { LabelCodes } from '@/lib/documents/label-layout'
import AdminTypeahead from '@/components/admin/AdminTypeahead'
import CopySku from '@/components/ui/CopySku'
import { Sk } from '@/components/admin/kit/skeleton'
import { fileNameFrom } from '@jeffi/api-contracts'

type Mode = 'batch' | 'serial'

function RowsLoading() {
  return (
    <div className="space-y-1.5">
      {[0, 1, 2, 3].map(i => (
        <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-lg border border-border-default">
          <Sk className="h-4 w-4 shrink-0" />
          <div className="flex-1 space-y-1.5">
            <Sk className="h-3.5 w-2/3" />
            <Sk className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

interface BatchRow {
  id: string
  lot_number: string | null
  expiry_date: string | null
  manufacture_date: string | null
  quantity_remaining: number
  product_name: string
  sku: string
  variant_name: string | null
}

interface SerialRow {
  serial_number: string
  batch_id: string | null
  lot_number: string | null
}

interface SerialProductRow {
  product_id: string
  variant_id: string | null
  product_name: string
  sku: string
  variant_name: string | null
  in_stock_count: number
}

function fmtDate(d: string | null) {
  if (!d) return '—'
  return String(d).slice(0, 10)
}

export interface BatchSerialLabelPickerProps {
  mode: Mode
  /** Size specs; defaults to the full LABEL_SIZES list. */
  labelSizes?: LabelSpec[]
  /** Pre-select these batch ids on mount (batch mode). */
  preselectedBatchIds?: string[]
  /** Pre-select these serials on mount (serial mode). */
  preselectedSerials?: string[]
  /** Load one specific product's batches/serials and hide the search box. */
  lockProduct?: { product_id: string; variant_id?: string | null; name?: string }
  /** Tighter layout for use inside a modal. */
  compact?: boolean
}

export default function BatchSerialLabelPicker({
  mode,
  labelSizes = LABEL_SIZES,
  preselectedBatchIds,
  preselectedSerials,
  lockProduct,
  compact = false,
}: BatchSerialLabelPickerProps) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const { showToast } = useToast()
  const printableSizes = labelSizes.filter(s => s.size !== 'shelf-card')
  const [selectedSize, setSelectedSize] = useState<LabelSize>('40x60')
  const [outputMode, setOutputMode] = useState<'thermal' | 'sheet'>('thermal')
  const [copies, setCopies] = useState(1)
  const [downloading, setDownloading] = useState(false)
  const [showPrice, setShowPrice] = useState(false)
  const [qrAction, setQrAction] = useState(false)
  const [codes, setCodes] = useState<LabelCodes>('both')
  const actionOn = qrAction && codes !== 'barcode'

  // ── Batch mode state ──
  const [query, setQuery] = useState('')
  const [batches, setBatches] = useState<BatchRow[]>([])
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>(preselectedBatchIds ?? [])
  // Per-batch label count (defaults to the batch's quantity_remaining).
  const [batchCounts, setBatchCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(false)

  // ── Serial mode state ──
  const [serials, setSerials] = useState<SerialRow[]>([])
  const [selectedSerials, setSelectedSerials] = useState<string[]>(preselectedSerials ?? [])
  const [resolvedProduct, setResolvedProduct] = useState<{ id: string; name: string } | null>(
    lockProduct ? { id: lockProduct.product_id, name: lockProduct.name || '' } : null
  )
  // Serialized-product picker: admin searches/selects a product, then its serials load.
  const [serialProducts, setSerialProducts] = useState<SerialProductRow[]>([])
  const [serialProductQuery, setSerialProductQuery] = useState('')
  const [serialProductsLoading, setSerialProductsLoading] = useState(false)
  const [chosenProduct, setChosenProduct] = useState<SerialProductRow | null>(null)

  const isMobile = useIsMobile()
  const [cameraOpen, setCameraOpen] = useState(false)

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const activeSize = printableSizes.find(s => s.size === selectedSize) ?? printableSizes[0]

  // Default a batch's count to its remaining qty the first time it appears.
  const ensureBatchCount = useCallback((b: BatchRow) => {
    setBatchCounts(prev =>
      prev[b.id] != null ? prev : { ...prev, [b.id]: Math.max(1, Math.round(Number(b.quantity_remaining) || 1)) }
    )
  }, [])

  // Batch search (debounced). When lockProduct is set, load that product's batches.
  useEffect(() => {
    if (mode !== 'batch') return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    const run = () => {
      setLoading(true)
      const url = lockProduct
        ? `/api/admin/labels/batch/list?product_id=${encodeURIComponent(lockProduct.product_id)}`
        : `/api/admin/labels/batch/list?q=${encodeURIComponent(query)}`
      fetch(url, { credentials: 'include' })
        .then(r => r.json())
        .then(d => {
          const rows: BatchRow[] = d.batches || []
          setBatches(rows)
          // Seed default counts for every listed batch.
          setBatchCounts(prev => {
            const next = { ...prev }
            for (const b of rows)
              if (next[b.id] == null) next[b.id] = Math.max(1, Math.round(Number(b.quantity_remaining) || 1))
            return next
          })
        })
        .catch(() => setBatches([]))
        .finally(() => setLoading(false))
    }
    if (lockProduct) run()
    else debounceRef.current = setTimeout(run, 250)
  }, [query, mode, lockProduct])

  // Serial lookup: resolve a scanned/entered product code, then load its in-stock serials.
  const loadSerialsForProduct = useCallback(
    async (code: string) => {
      const trimmed = code.trim()
      if (!trimmed) return
      try {
        const res = await fetch('/api/admin/scan/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ code: trimmed }),
        })
        const data = await res.json().catch(() => ({}))
        if (data.kind === 'serial') {
          setSelectedSerials(prev =>
            prev.includes(data.serial.serial_number) ? prev : [...prev, data.serial.serial_number]
          )
          setResolvedProduct({ id: data.serial.product_id, name: data.serial.product_name })
          showToast(t('batchLabels.addedSerial', { serial: String(data.serial.serial_number) }), 'success')
          return
        }
        if (!data.item) {
          showToast(t('batchLabels.notFound', { code: trimmed }), 'error')
          return
        }
        const pid = data.item.product_id
        setResolvedProduct({ id: pid, name: data.item.name })
        const sres = await fetch(
          `/api/admin/inventory/serials/available?product_id=${pid}${data.item.variant_id ? `&variant_id=${data.item.variant_id}` : ''}`,
          { credentials: 'include' }
        )
        const sdata = await sres.json().catch(() => ({}))
        setSerials(sdata.serials || [])
        if (!(sdata.serials || []).length) showToast(t('batchLabels.noSerials'), 'info')
      } catch {
        showToast(t('batchLabels.lookupFailed'), 'error')
      }
    },
    [showToast, t]
  )

  // Serial mode with lockProduct: load that product's serials on mount.
  useEffect(() => {
    if (mode !== 'serial' || !lockProduct) return
    const load = async () => {
      const sres = await fetch(
        `/api/admin/inventory/serials/available?product_id=${lockProduct.product_id}${lockProduct.variant_id ? `&variant_id=${lockProduct.variant_id}` : ''}`,
        { credentials: 'include' }
      )
      const sdata = await sres.json().catch(() => ({}))
      setSerials(sdata.serials || [])
    }
    load()
  }, [mode, lockProduct])

  // Serial mode (not locked): list serialized products for the picker, debounced.
  useEffect(() => {
    if (mode !== 'serial' || lockProduct || chosenProduct) return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => {
      setSerialProductsLoading(true)
      fetch(`/api/admin/labels/serial/products?q=${encodeURIComponent(serialProductQuery)}`, { credentials: 'include' })
        .then(r => r.json())
        .then(d => setSerialProducts(d.products || []))
        .catch(() => setSerialProducts([]))
        .finally(() => setSerialProductsLoading(false))
    }, 250)
  }, [mode, lockProduct, chosenProduct, serialProductQuery])

  const openSerialProduct = useCallback(async (p: SerialProductRow) => {
    setChosenProduct(p)
    setResolvedProduct({
      id: p.product_id,
      name: p.variant_name ? `${p.product_name} — ${p.variant_name}` : p.product_name,
    })
    const sres = await fetch(
      `/api/admin/inventory/serials/available?product_id=${p.product_id}${p.variant_id ? `&variant_id=${p.variant_id}` : ''}`,
      { credentials: 'include' }
    )
    const sdata = await sres.json().catch(() => ({}))
    setSerials(sdata.serials || [])
  }, [])

  // Admin picks a serialized product → load its in-stock serials.
  const chooseSerialProduct = useCallback(
    async (p: SerialProductRow) => {
      setSelectedSerials([])
      await openSerialProduct(p)
    },
    [openSerialProduct]
  )

  // Hardware scanner (serial mode, not locked): a scan loads serials or selects one.
  useBarcodeScanner({ onScan: loadSerialsForProduct, enabled: mode === 'serial' && !lockProduct })

  function toggleBatch(b: BatchRow) {
    ensureBatchCount(b)
    setSelectedBatchIds(prev => (prev.includes(b.id) ? prev.filter(x => x !== b.id) : [...prev, b.id]))
  }
  function updateBatchCount(id: string, c: number) {
    setBatchCounts(prev => ({ ...prev, [id]: Math.max(1, Math.min(9999, Math.round(c) || 1)) }))
  }
  function toggleSerial(sn: string) {
    setSelectedSerials(prev => (prev.includes(sn) ? prev.filter(x => x !== sn) : [...prev, sn]))
  }

  // Camera reads answer null once something is selected, else why not (the camera stays open on that).
  async function selectBatchFromCamera(raw: string): Promise<string | null> {
    const code = raw.trim()
    if (parseLabelUrl(code)) return t('batchLabels.productCodeScanLot')
    const matches = (b: BatchRow) => (b.lot_number || '').toLowerCase() === code.toLowerCase() || code === `BATCH:${b.id}`
    let batch = batches.find(matches)
    if (!batch && !lockProduct) {
      // The list holds only the first 50.
      const res = await fetch(`/api/admin/labels/batch/list?q=${encodeURIComponent(code)}`, { credentials: 'include' })
      const data = await res.json().catch(() => ({}))
      batch = (data.batches as BatchRow[] | undefined)?.find(matches)
      if (batch) setQuery(code)
    }
    if (!batch) return t('batchLabels.noBatchMatches', { code })
    const { id, lot_number } = batch
    ensureBatchCount(batch)
    setSelectedBatchIds(prev => (prev.includes(id) ? prev : [...prev, id]))
    showToast(t('batchLabels.selectedLot', { lot: lot_number || id.slice(0, 6) }), 'success')
    return null
  }

  async function selectSerialFromCamera(raw: string): Promise<string | null> {
    const code = raw.trim()
    if (parseLabelUrl(code)) return t('batchLabels.productCodeScanSerial')
    let serial = serials.find(s => s.serial_number.toLowerCase() === code.toLowerCase())?.serial_number
    if (!serial) {
      if (lockProduct || chosenProduct) return t('batchLabels.notInStockSerial', { code })
      const res = await fetch('/api/admin/scan/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ code }),
      })
      if (res.status === 403) return t('batchLabels.noLookupPermission')
      const data = await res.json().catch(() => ({}))
      if (data.kind !== 'serial') return t('batchLabels.noSerialFound', { code })
      const s = data.serial
      serial = s.serial_number as string
      // Open the serial's product so what was selected is on screen.
      await openSerialProduct({
        product_id: s.product_id,
        variant_id: s.variant_id ?? null,
        product_name: s.product_name,
        sku: s.product_sku ?? '',
        variant_name: s.variant_name ?? null,
        in_stock_count: 0,
      })
    }
    const sn = serial
    setSelectedSerials(prev => (prev.includes(sn) ? prev : [...prev, sn]))
    showToast(t('batchLabels.addedSerial', { serial: sn }), 'success')
    return null
  }

  const cameraButton = isMobile && (
    <button
      type="button"
      onClick={() => setCameraOpen(true)}
      className="mb-3 flex h-11 max-md:h-control w-full items-center justify-center gap-2 rounded-lg border border-orange-500 text-sm font-semibold text-orange-500"
    >
      <ScanBarcode className="h-5 w-5" aria-hidden />
      {t('batchLabels.scanWithCamera')}
    </button>
  )

  // Total labels (batch: sum of per-batch counts × copies; serial: count × copies).
  const totalLabels =
    mode === 'batch'
      ? selectedBatchIds.reduce((s, id) => s + (batchCounts[id] ?? 1), 0) * copies
      : selectedSerials.length * copies

  // Preview: first selected item (or first listed), rendered batch/serial-specific.
  const previewBatch =
    mode === 'batch' ? (batches.find(b => b.id === (selectedBatchIds[0] ?? batches[0]?.id)) ?? null) : null
  const previewSerial =
    mode === 'serial'
      ? (() => {
          const sn = selectedSerials[0] ?? serials[0]?.serial_number
          const row = serials.find(s => s.serial_number === sn)
          if (!sn) return null
          return {
            productName: resolvedProduct?.name || 'Product',
            serialNumber: sn,
            sku: chosenProduct?.sku ?? null,
            lotNumber: row?.lot_number ?? null,
          }
        })()
      : null

  async function download() {
    const payload: any = {
      copies,
      sheet: outputMode === 'sheet',
      size: selectedSize,
      showPrice,
      qrAction: actionOn,
      codes,
    }
    if (mode === 'batch') {
      if (!selectedBatchIds.length) {
        showToast(t('batchLabels.selectOneBatch'), 'error')
        return
      }
      payload.batches = selectedBatchIds.map(id => ({ id, count: batchCounts[id] ?? 1 }))
    } else {
      if (!selectedSerials.length) {
        showToast(t('batchLabels.selectOneSerial'), 'error')
        return
      }
      payload.serial_numbers = selectedSerials
    }
    setDownloading(true)
    try {
      const res = await fetch('/api/admin/labels/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error(d.error || tc('status.failed'))
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileNameFrom(res, `${mode}-labels.pdf`)
      a.click()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      showToast(e.message || t('labelPreview.downloadFailed'), 'error')
    } finally {
      setDownloading(false)
    }
  }

  const selectedCount = mode === 'batch' ? selectedBatchIds.length : selectedSerials.length
  // A sheet label is the size of the die-cut stock, not of the thermal roll.
  const stock = outputMode === 'sheet' ? SHEET_STOCK[activeSize.size] : undefined
  const previewScale = Math.min(
    200 / (stock ? stock.labelW * MM : activeSize.widthPt),
    240 / (stock ? stock.labelH * MM : activeSize.heightPt)
  )

  return (
    <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_18rem]'} gap-4`}>
      <div className="space-y-4 min-w-0">
        {/* Label Size */}
        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('labelPreview.labelSize')}</h2>
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {printableSizes.map(spec => {
              const isActive = spec.size === selectedSize
              const maxDim = Math.max(spec.widthMm, spec.heightMm)
              const rW = Math.round((spec.widthMm / maxDim) * 34)
              const rH = Math.round((spec.heightMm / maxDim) * 34)
              return (
                <button
                  key={spec.size}
                  type="button"
                  onClick={() => setSelectedSize(spec.size)}
                  className={`flex flex-col items-center gap-2 py-3 px-2 rounded-lg border-2 transition-all ${
                    isActive
                      ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20'
                      : 'border-border-default hover:border-orange-300 bg-surface-secondary'
                  }`}
                >
                  <div className="flex items-center justify-center h-9 w-full">
                    <div
                      style={{ width: rW, height: rH }}
                      className={`border-2 rounded-sm transition-colors ${
                        isActive ? 'border-orange-500 bg-orange-100 dark:bg-orange-800/30' : 'border-border-strong'
                      }`}
                    />
                  </div>
                  <span
                    className={`text-[11px] font-semibold leading-tight text-center ${
                      isActive ? 'text-orange-600 dark:text-orange-400' : 'text-foreground-secondary'
                    }`}
                  >
                    {spec.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Output + copies */}
        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5 flex flex-wrap items-center gap-3">
          <CodesToggle value={codes} onChange={setCodes} />
          <div className="flex flex-wrap items-center gap-2">
            {(['thermal', 'sheet'] as const).map(m => (
              <button
                key={m}
                type="button"
                onClick={() => setOutputMode(m)}
                className={`px-3 h-control-sm rounded-lg text-sm font-medium border transition-colors ${outputMode === m ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
              >
                {m === 'thermal' ? t('labelPreview.thermalPerPage') : t('labelPreview.a4Sheet')}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-foreground-secondary">
            {t('labelPreview.copies')}
            <input
              type="number"
              min={1}
              max={100}
              value={copies}
              onChange={e => setCopies(Math.max(1, Math.min(100, parseInt(e.target.value) || 1)))}
              className="w-16 px-2 py-1 max-md:h-control rounded-lg border border-border-default bg-surface text-sm"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowPrice(v => !v)}
            title={t('labelPreview.printPriceTitle')}
            className={`px-3 h-control-sm rounded-lg text-sm font-medium border transition-colors ${showPrice ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            {showPrice ? t('labelPreview.printPriceOn') : t('labelPreview.printPriceOff')}
          </button>
          <button
            type="button"
            onClick={() => setQrAction(v => !v)}
            disabled={codes === 'barcode'}
            title={t('labelPreview.qrActionTitle')}
            className={`px-3 h-control-sm rounded-lg text-sm font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${actionOn ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400' : 'border-border-default text-foreground-secondary hover:bg-surface-secondary'}`}
          >
            {actionOn ? t('labelPreview.qrActionOn') : t('labelPreview.qrActionOff')}
          </button>
          <button
            type="button"
            onClick={download}
            disabled={downloading || selectedCount === 0}
            className="w-full sm:w-auto sm:ms-auto px-4 h-control whitespace-nowrap rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {downloading ? t('labelPreview.generating') : t('labelPreview.downloadCount', { count: totalLabels })}
          </button>
        </div>

        {/* Picker */}
        {mode === 'batch' ? (
          <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-3">{t('batchLabels.selectBatches')}</h2>
            {cameraButton}
            {!lockProduct && (
              <div className="mb-3">
                <AdminTypeahead
                  type="batch_products"
                  value={query}
                  onChange={setQuery}
                  onSelect={item => {
                    const parts = item.id.split('\x1f')
                    setQuery(parts[3] || parts[1] || '')
                  }}
                  placeholder={t('batchLabels.batchSearchPlaceholder')}
                  inputClassName="w-full px-3 py-1.5 ps-9 rounded-lg border border-border-default bg-surface-secondary text-foreground text-sm placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-orange-400"
                />
              </div>
            )}
            {loading ? (
              <RowsLoading />
            ) : batches.length === 0 ? (
              <p className="text-sm text-foreground-muted py-4 text-center">{t('batchLabels.noBatches')}</p>
            ) : (
              <div className="space-y-1.5 max-h-96 overflow-y-auto">
                {batches.map(b => {
                  const sel = selectedBatchIds.includes(b.id)
                  const cnt = batchCounts[b.id] ?? Math.max(1, Math.round(Number(b.quantity_remaining) || 1))
                  return (
                    <div
                      key={b.id}
                      className={`flex items-center gap-3 px-3 py-2 rounded-lg border transition-colors ${sel ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20' : 'border-border-default'}`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleBatch(b)}
                        className="flex items-center gap-3 flex-1 min-w-0 text-start"
                      >
                        <div
                          className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${sel ? 'border-orange-500 bg-orange-500' : 'border-border-strong'}`}
                        >
                          {sel && (
                            <svg
                              className="w-2.5 h-2.5 text-white"
                              viewBox="0 0 10 10"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={2}
                            >
                              <path d="M1.5 5L4 7.5 8.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p
                            className="text-sm font-medium text-foreground truncate"
                            title={`${b.product_name}${b.variant_name ? ` — ${b.variant_name}` : ''}`}
                          >
                            {b.product_name}
                            {b.variant_name ? ` — ${b.variant_name}` : ''}
                          </p>
                          <p className="text-[11px] text-foreground-muted [overflow-wrap:anywhere]">
                            {t('batchLabels.batchLine', {
                              lot: b.lot_number || '—',
                              expiry: fmtDate(b.expiry_date),
                              qty: String(Number(b.quantity_remaining)),
                            })}
                          </p>
                        </div>
                      </button>
                      {sel && (
                        <div className="flex items-center gap-1 shrink-0" title={t('batchLabels.labelsForBatch')}>
                          <button
                            type="button"
                            onClick={() => updateBatchCount(b.id, cnt - 1)}
                            aria-label={t('lineItems.decrease')}
                            className="w-[26px] max-md:w-control h-[26px] max-md:h-control rounded border border-border-default text-foreground-secondary hover:bg-surface-secondary"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={1}
                            value={cnt}
                            onChange={e => updateBatchCount(b.id, parseInt(e.target.value) || 1)}
                            className="field-xs w-12 text-center border border-border-default bg-surface"
                          />
                          <button
                            type="button"
                            onClick={() => updateBatchCount(b.id, cnt + 1)}
                            aria-label={t('lineItems.increase')}
                            className="w-[26px] max-md:w-control h-[26px] max-md:h-control rounded border border-border-default text-foreground-secondary hover:bg-surface-secondary"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-1">{t('batchLabels.selectSerials')}</h2>
            {cameraButton}
            {/* Product picker: pick a serialized product, then its in-stock serials load.
                Skipped when the popup locks a single product, or once a product is chosen. */}
            {!lockProduct && !chosenProduct ? (
              <>
                <p className="text-[11px] text-foreground-muted mb-3">
                  {t('batchLabels.serialHint')}
                </p>
                <div className="mb-3">
                  <AdminTypeahead
                    type="serial_products"
                    value={serialProductQuery}
                    onChange={setSerialProductQuery}
                    onSelect={item => {
                      const parts = item.id.split('\x1f')
                      const rawId = parts[0] ?? ''
                      const productId = parts[12] || ''
                      const parentVariantId = parts[14] || ''
                      const variantId = rawId.startsWith('variant:')
                        ? rawId.slice('variant:'.length)
                        : parentVariantId || null
                      const name = parts[2] ? `${parts[1]} — ${parts[2]}` : (parts[1] ?? '')
                      if (productId)
                        chooseSerialProduct({
                          product_id: productId,
                          variant_id: variantId,
                          product_name: parts[1] ?? '',
                          sku: parts[3] ?? '',
                          variant_name: parts[2] || null,
                          in_stock_count: 0,
                        })
                    }}
                    placeholder={t('batchLabels.serialSearchPlaceholder')}
                    inputClassName="w-full px-3 py-1.5 ps-9 rounded-lg border border-border-default bg-surface-secondary text-foreground text-sm placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-orange-400"
                  />
                </div>
                {serialProductsLoading ? (
                  <RowsLoading />
                ) : serialProducts.length === 0 ? (
                  <p className="text-sm text-foreground-muted py-4 text-center">
                    {t('batchLabels.noSerialProducts')}
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-96 overflow-y-auto">
                    {serialProducts.map(p => (
                      <button
                        key={`${p.product_id}:${p.variant_id || ''}`}
                        type="button"
                        onClick={() => chooseSerialProduct(p)}
                        className="w-full flex items-center gap-3 px-3 py-2 max-md:min-h-control rounded-lg border border-border-default hover:bg-surface-secondary text-start transition-colors"
                      >
                        <div className="flex-1 min-w-0">
                          <p
                            className="text-sm font-medium text-foreground truncate"
                            title={`${p.product_name}${p.variant_name ? ` — ${p.variant_name}` : ''}`}
                          >
                            {p.product_name}
                            {p.variant_name ? ` — ${p.variant_name}` : ''}
                          </p>
                          <p className="text-[11px] text-foreground-muted font-mono [overflow-wrap:anywhere]">
                            <span className="inline-flex items-center gap-1">
                              {p.sku}
                              {p.sku && <CopySku sku={p.sku} />}
                            </span>
                          </p>
                        </div>
                        <span className="text-[11px] text-foreground-muted shrink-0">{t('batchLabels.inStock', { count: String(p.in_stock_count) })}</span>
                        <svg
                          className="w-4 h-4 text-foreground-muted shrink-0 rtl:-scale-x-100"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                        </svg>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <>
                {resolvedProduct && (
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <p className="min-w-0 break-words text-xs text-foreground-secondary">
                      {t.rich('batchLabels.productName', {
                        name: resolvedProduct.name,
                        b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
                      })}
                    </p>
                    {!lockProduct && (
                      <button
                        type="button"
                        onClick={() => {
                          setChosenProduct(null)
                          setSerials([])
                          setSelectedSerials([])
                          setResolvedProduct(null)
                        }}
                        className="shrink-0 text-xs text-orange-500 hover:text-orange-600 font-medium"
                      >
                        {t('batchLabels.changeProduct')}
                      </button>
                    )}
                  </div>
                )}
                {serials.length > 0 && (
                  <div className="flex items-center justify-between mb-2">
                    <button
                      type="button"
                      onClick={() => setSelectedSerials(serials.map(s => s.serial_number))}
                      className="text-xs text-orange-500 hover:text-orange-600 font-medium"
                    >
                      {t('batchLabels.selectAll', { count: serials.length })}
                    </button>
                    {selectedSerials.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedSerials([])}
                        className="text-xs text-foreground-muted hover:text-foreground"
                      >
                        {tc('actions.clear')}
                      </button>
                    )}
                  </div>
                )}
                <div className="space-y-1 max-h-96 overflow-y-auto">
                  {serials.map(s => {
                    const sel = selectedSerials.includes(s.serial_number)
                    return (
                      <button
                        key={s.serial_number}
                        type="button"
                        onClick={() => toggleSerial(s.serial_number)}
                        className={`w-full flex items-center gap-3 px-3 py-1.5 max-md:min-h-control rounded-lg border text-start transition-colors ${sel ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20' : 'border-border-default hover:bg-surface-secondary'}`}
                      >
                        <div
                          className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 ${sel ? 'border-orange-500 bg-orange-500' : 'border-border-strong'}`}
                        >
                          {sel && (
                            <svg
                              className="w-2.5 h-2.5 text-white"
                              viewBox="0 0 10 10"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={2}
                            >
                              <path d="M1.5 5L4 7.5 8.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          )}
                        </div>
                        <span className="text-sm font-mono text-foreground truncate" title={s.serial_number}>{s.serial_number}</span>
                        {s.lot_number && (
                          <span className="text-[10px] text-foreground-muted ms-auto max-w-[40%] shrink-0 truncate" title={s.lot_number}>{t('batchLabels.lot', { lot: s.lot_number })}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Preview */}
      <div className={compact ? '' : 'admin-sticky-pane self-start'}>
        <div className="bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('labelPreview.preview')}</h3>
            <span className="text-[11px] text-foreground-muted">{activeSize.label}</span>
          </div>
          <div className="flex items-center justify-center bg-surface-secondary rounded-lg p-4 min-h-[120px]">
            <BatchSerialPreview
              size={activeSize}
              mode={mode}
              batch={
                mode === 'batch'
                  ? previewBatch
                    ? {
                        productName: previewBatch.product_name,
                        variantName: previewBatch.variant_name,
                        sku: previewBatch.sku,
                        lotNumber: previewBatch.lot_number,
                        manufactureDate: previewBatch.manufacture_date
                          ? fmtDate(previewBatch.manufacture_date)
                          : null,
                        expiryDate: previewBatch.expiry_date ? fmtDate(previewBatch.expiry_date) : null,
                        quantity: Math.round(Number(previewBatch.quantity_remaining) || 0),
                      }
                    : null
                  : null
              }
              serial={mode === 'serial' ? previewSerial : null}
              scale={previewScale}
              codes={codes}
              qrUrl={actionOn ? previewActionUrl() : undefined}
              sheet={outputMode === 'sheet'}
            />
          </div>
          <p className="mt-2 text-[11px] text-foreground-muted">
            {stock ? `${t('labelPreview.sheetStock', { name: stock.name })} ` : ''}
            {t('labelPreview.actualSize')}
            {showPrice ? ` ${t('batchLabels.priceNotShown')}` : ''}
          </p>
          <div className="mt-3 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span className="text-foreground-muted">{t('labelPreview.size')}</span>
              <span className="text-foreground">{activeSize.label}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-muted">{t('labelPreview.format')}</span>
              <span className="text-foreground">{outputMode === 'sheet' ? t('batchLabels.a4SheetFormat') : t('labelPreview.thermal')}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-muted">{t('labelPreview.items')}</span>
              <span className="text-foreground">{selectedCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-muted">{t('labelPreview.totalLabels')}</span>
              <span className="text-foreground font-semibold">{totalLabels || '—'}</span>
            </div>
          </div>
        </div>
      </div>
      <CameraScanDialog
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCode={mode === 'batch' ? selectBatchFromCamera : selectSerialFromCamera}
        title={mode === 'batch' ? t('batchLabels.scanLotTitle') : t('batchLabels.scanSerialTitle')}
      />
    </div>
  )
}

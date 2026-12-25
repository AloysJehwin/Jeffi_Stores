'use client'

import { useState, useEffect, useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { LABEL_SIZES, SHEET_STOCK, MM, type LabelSize } from '@/lib/documents/label-sizes'
import type { LabelCodes } from '@/lib/documents/label-layout'
import { CodesToggle, LabelPreview } from '@/components/admin/label-preview'
import CopySku from '@/components/ui/CopySku'
import { useToast } from '@/contexts/ToastContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { Download } from 'lucide-react'
import { Dialog } from '@/components/admin/kit'
import Toggle from '@/components/ui/Toggle'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import Ltr from '@/components/ui/Ltr'

interface LabelEntry {
  id: string
  name: string
  variant_name: string | null
  sku: string
  mrp: number | null
  price_ex_gst: number | null
  base_price: number
  gst_percentage: number
  brand_name: string | null
  fragile?: boolean | null
  hazardous?: boolean | null
  flammable?: boolean | null
}

interface Props {
  product: { id: string; name: string; has_variants: boolean } | null
  onClose: () => void
}

export default function ProductLabelModal({ product, onClose }: Props) {
  const [entries, setEntries] = useState<LabelEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [size, setSize] = useState<LabelSize>('40x60')
  const [outputMode, setOutputMode] = useState<'thermal' | 'sheet'>('thermal')
  const [copies, setCopies] = useState(1)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const [modalSize, setModalSize] = useState<'sm' | 'md' | 'lg'>('md')
  const [showPrice, setShowPrice] = useState(false)
  const [codes, setCodes] = useState<LabelCodes>('both')
  const { showToast } = useToast()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const india = useStoreIsIndia()
  const f = useStoreFormatters()

  const spec = LABEL_SIZES.find(s => s.size === size)!

  const stock = outputMode === 'sheet' ? SHEET_STOCK[size] : undefined
  const widthMm = stock?.labelW ?? spec.widthMm
  const heightMm = stock?.labelH ?? spec.heightMm
  // Wide enough for text to stay readable, narrow enough for a phone.
  const previewScale = Math.min(220 / (widthMm * MM), 200 / (heightMm * MM))

  const previewEntry = previewId
    ? (entries.find(e => e.id === previewId) ?? null)
    : (entries.find(e => selected.has(e.id)) ?? null)

  useEffect(() => {
    if (!product) return
    setLoading(true)
    setEntries([])
    setSelected(new Set())
    setPreviewId(null)
    setError('')
    fetch(`/api/admin/labels/products?q=&limit=200&product_id=${product.id}`)
      .then(r => r.json())
      .then(d => {
        const rows: LabelEntry[] = d.products || []
        setEntries(rows)
        setSelected(new Set(rows.map((e: LabelEntry) => e.id)))
        if (rows.length > 0) setPreviewId(rows[0].id)
      })
      .catch(() => setError(t('products.label.loadFailed')))
      .finally(() => setLoading(false))
  }, [product?.id])

  useEffect(() => {
    if (!product) return
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [product])

  const toggleEntry = useCallback((id: string) => {
    setSelected(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
    setPreviewId(id)
  }, [])

  const selectAll = () => setSelected(new Set(entries.map(e => e.id)))
  const clearAll = () => setSelected(new Set())

  async function handleDownload() {
    const ids = entries.filter(e => selected.has(e.id)).map(e => e.id)
    if (ids.length === 0) return
    setDownloading(true)
    try {
      const res = await fetch('/api/admin/labels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_ids: ids, size, copies, sheet: outputMode === 'sheet', showPrice, codes }),
      })
      if (!res.ok) {
        const d = await res.json()
        throw new Error(d.error || t('products.label.generateFailed'))
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `labels-${size}-${product!.name.slice(0, 30).replace(/\s+/g, '-')}-${new Date().toISOString().slice(0, 10)}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e: any) {
      showToast(e.message || t('products.label.downloadFailed'), 'error')
    } finally {
      setDownloading(false)
    }
  }

  if (!product) return null

  const totalLabels = selected.size * copies

  const sizeToggle = (
    <div className="flex border border-border-default max-md:border-0 rounded-lg overflow-hidden">
      {(['sm', 'md', 'lg'] as const).map((s, i) => (
        <button
          key={s}
          type="button"
          onClick={() => setModalSize(s)}
          title={s === 'sm' ? t('products.label.compact') : s === 'md' ? t('products.label.normal') : t('products.label.wide')}
          className={`px-2 h-6 max-md:h-control max-md:min-w-control text-[10px] font-medium transition-colors ${i > 0 ? 'border-s border-border-default' : ''} ${
            modalSize === s ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:bg-surface-secondary'
          }`}
        >
          {s === 'sm' ? 'S' : s === 'md' ? 'M' : 'L'}
        </button>
      ))}
    </div>
  )

  return (
    <Dialog
      open={!!product}
      onClose={onClose}
      zIndex="z-[300]"
      size={modalSize === 'sm' ? 'md' : modalSize === 'lg' ? 'xl' : 'lg'}
      title={
        <span className="flex items-center gap-3">
          {t('products.label.title')}
          {sizeToggle}
        </span>
      }
      description={product.name}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-foreground-muted">
            {t('products.label.summary', { items: selected.size, labels: totalLabels })}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="control-md border border-border-default text-foreground-secondary hover:bg-surface-secondary">
              {tc('actions.cancel')}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={selected.size === 0 || downloading || loading}
              className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Download className="w-4 h-4" />
              {downloading ? t('products.label.generating') : t('products.label.downloadPdf')}
            </button>
          </div>
        </div>
      }
    >
      <div className="-m-5">
        <div className="overflow-y-auto flex-1 p-5 space-y-5 max-md:space-y-4">
          <div>
            <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">{t('products.label.labelSize')}</p>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
              {LABEL_SIZES.map(s => (
                <button
                  key={s.size}
                  onClick={() => setSize(s.size)}
                  className={`flex flex-col items-center gap-1.5 py-2 max-md:min-h-control px-1 rounded-lg border-2 transition-all text-center ${
                    size === s.size
                      ? 'border-accent-500 bg-accent-500/5'
                      : 'border-border-default hover:border-accent-300 bg-surface-secondary'
                  }`}
                >
                  {(() => {
                    const maxD = Math.max(s.widthMm, s.heightMm)
                    const rW = Math.round((s.widthMm / maxD) * 24)
                    const rH = Math.round((s.heightMm / maxD) * 24)
                    return (
                      <div className="flex items-center justify-center h-7 w-full">
                        <div
                          style={{ width: rW, height: rH }}
                          className={`border-2 rounded-sm ${size === s.size ? 'border-accent-500 bg-accent-500/15' : 'border-border-secondary'}`}
                        />
                      </div>
                    )
                  })()}
                  <span
                    className={`text-[9px] font-semibold leading-tight ${size === s.size ? 'text-accent-500' : 'text-foreground-muted'}`}
                  >
                    {s.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <div className="flex-1">
              <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">{t('products.label.format')}</p>
              <div className="flex gap-1.5">
                {(['thermal', 'sheet'] as const).map(m => (
                  <button
                    key={m}
                    onClick={() => setOutputMode(m)}
                    className={`flex-1 h-control-sm px-2 rounded-lg border text-xs font-medium transition-colors ${
                      outputMode === m
                        ? 'border-accent-500 bg-accent-500/5 text-accent-500'
                        : 'border-border-default text-foreground-secondary hover:border-accent-300'
                    }`}
                  >
                    {m === 'thermal' ? t('products.label.thermal') : t('products.label.a4Sheet')}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1">
              <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">
                {t('products.label.copiesEach')}
              </p>
              <input
                type="number"
                min={1}
                max={100}
                value={copies}
                onChange={e => setCopies(Math.max(1, Math.min(100, parseInt(e.target.value) || 1)))}
                className="w-full px-2 h-control-sm rounded-lg border border-border-default bg-surface-secondary text-foreground text-sm"
              />
            </div>
            <div className="flex-1">
              <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">
                {t('products.label.printPrice')}
              </p>
              <div className="flex h-control-sm items-center">
                <Toggle id="label-show-price" size="sm" checked={showPrice} onChange={setShowPrice} label={showPrice ? t('products.label.on') : t('products.label.off')} />
              </div>
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide mb-2">{t('products.label.codes')}</p>
            <div className="flex">
              <CodesToggle value={codes} onChange={setCodes} />
            </div>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide">
                  {product.has_variants ? t('products.label.variants') : t('products.columns.product')}
                </p>
                {entries.length > 1 && (
                  <div className="flex gap-2">
                    <button onClick={selectAll} className="text-[10px] text-accent-500 hover:text-accent-600">
                      {t('products.label.all')}
                    </button>
                    <span className="text-foreground-muted text-[10px]">·</span>
                    <button onClick={clearAll} className="text-[10px] text-foreground-muted hover:text-red-500">
                      {t('products.label.none')}
                    </button>
                  </div>
                )}
              </div>

              {loading ? (
                <div className="py-2">
                  <LoadingLines lines={4} />
                </div>
              ) : entries.length === 0 ? (
                <div className="text-xs text-foreground-muted py-4 text-center">{t('products.label.noData')}</div>
              ) : (
                <div className="space-y-1 max-h-56 overflow-y-auto pe-1 py-0.5">
                  {entries.map(e => (
                    <label
                      key={e.id}
                      onClick={() => setPreviewId(e.id)}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-lg cursor-pointer transition-colors ${
                        previewId === e.id
                          ? 'bg-accent-500/5 border border-accent-500/40'
                          : 'hover:bg-surface-secondary border border-transparent'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(e.id)}
                        onChange={() => toggleEntry(e.id)}
                        onClick={ev => ev.stopPropagation()}
                        className="w-3.5 h-3.5 flex-shrink-0 accent-accent-500"
                      />
                      <div className="flex-1 min-w-0">
                        {e.variant_name ? (
                          <div className="text-sm font-medium text-foreground truncate" title={e.variant_name}>{e.variant_name}</div>
                        ) : (
                          <div className="text-sm font-medium text-foreground truncate" title={e.name}>{e.name}</div>
                        )}
                        <div className="text-xs text-foreground-muted">
                          <span className="inline-flex max-w-full items-center gap-1">
                            <span className="min-w-0 break-all"><Ltr>{e.sku}</Ltr></span>
                            {e.sku && <CopySku sku={e.sku} />}
                          </span>
                        </div>
                      </div>
                      <div className="text-xs font-semibold text-primary-500 shrink-0">
                        {india ? `Rs. ${Number(e.base_price).toFixed(2)}` : f.money(Number(e.base_price))}
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="flex min-w-0 flex-col items-center gap-2 sm:shrink-0">
              <p className="text-xs font-semibold text-foreground-secondary uppercase tracking-wide self-start">
                {t('products.label.preview')}
              </p>
              <div className="flex min-h-[100px] min-w-[140px] max-w-full items-center justify-center rounded-xl bg-surface-secondary p-2">
                <LabelPreview
                  size={spec}
                  product={previewEntry}
                  scale={previewScale}
                  showPrice={showPrice}
                  codes={codes}
                  sheet={outputMode === 'sheet'}
                />
              </div>
              <p className="text-[10px] text-foreground-muted text-center">
                {widthMm} × {heightMm} mm
              </p>
              {previewEntry && (
                <p className="text-[10px] text-foreground-muted text-center max-w-[160px] truncate" title={previewEntry.variant_name || previewEntry.name}>
                  {previewEntry.variant_name || previewEntry.name}
                </p>
              )}
            </div>
          </div>

          <p className="text-[11px] text-foreground-muted">
            {stock ? t('products.label.printHintStock', { name: stock.name }) : t('products.label.printHint')}
          </p>

          {error && (
            <div className="[overflow-wrap:anywhere] bg-red-500/5 border border-red-500/40 rounded-lg px-3 py-2 text-xs text-red-700 dark:text-red-400">
              {error}
            </div>
          )}
        </div>

      </div>
    </Dialog>
  )
}

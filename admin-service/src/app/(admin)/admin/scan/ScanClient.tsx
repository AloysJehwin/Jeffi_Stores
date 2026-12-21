'use client'

import { useState, useEffect } from 'react'
import { useTranslations } from 'next-intl'
import CopySku from '@/components/ui/CopySku'
import { ScannerViewport } from '@/components/admin/scan/CameraScanner'
import { toResolvableCode } from '@/lib/admin/scan-code'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { fmtQty } from '@/lib/shared/number-display'
import { Sheet, TextInput, useActionToast } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import { useLiveRefresh } from '@/lib/client/live-refresh'

interface OrderInfo {
  id: string
  order_number: string
  status: string
  payment_status: string
  customer_name: string
}

interface ProductInfo {
  id: string
  product_id: string
  variant_id: string | null
  name: string
  variant_name: string | null
  sku: string
  slug: string
  mrp: number
  price_ex_gst: number | null
  base_price: number
  gst_percentage: number
  brand_name: string | null
  category_name: string | null
  gtin: string | null
  stock_status: string
  inventory_quantity: number
  is_active: boolean
  has_variants: boolean
  image_url: string | null
}

type Stage =
  | 'idle'
  | 'scanning'
  | 'looking_up'
  | 'found_order'
  | 'found_product'
  | 'not_found'
  | 'shipping'
  | 'updating'
  | 'done'
  | 'error'
  | 'unsupported'

const STATUS_COLORS: Record<string, string> = {
  pending: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
  confirmed: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  processing: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  shipped: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
  delivered: 'bg-green-500/10 text-green-700 dark:text-green-400',
  granted: 'bg-green-500/10 text-green-700 dark:text-green-400',
  cancelled: 'bg-red-500/10 text-red-600 dark:text-red-400',
  cancel_requested: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
}

type NextStatus = 'confirmed' | 'processing' | 'shipped' | 'delivered'

const VALID_TRANSITIONS: Record<string, NextStatus[]> = {
  pending: ['confirmed'],
  confirmed: ['processing'],
  processing: ['shipped'],
  shipped: ['delivered'],
}

// Order status -> `scan.status.*` key; others show as title case.
const STATUS_KEYS: Record<string, string> = {
  pending: 'pending',
  confirmed: 'confirmed',
  processing: 'processing',
  shipped: 'shipped',
  out_for_delivery: 'outForDelivery',
  delivered: 'delivered',
  granted: 'granted',
  cancelled: 'cancelled',
  cancel_requested: 'cancelRequested',
  cancel_rejected: 'cancelRejected',
  return_requested: 'returnRequested',
  return_approved: 'returnApproved',
  return_received: 'returnReceived',
  return_rejected: 'returnRejected',
  returned: 'returned',
  refunded: 'refunded',
}

function titleCase(s: string) {
  return s.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

function fmt2(n: number | null) {
  if (!n) return ''
  return `Rs. ${Number(n).toFixed(2)}`
}

export default function ScanClient() {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  // i18n-keys: admin.commerce.scan.status.*
  const statusLabel = (s: string) => (STATUS_KEYS[s] ? t(`scan.status.${STATUS_KEYS[s]}`) : titleCase(s))
  const [stage, setStage] = useState<Stage>('idle')
  const [order, setOrder] = useState<OrderInfo | null>(null)
  const [product, setProduct] = useState<ProductInfo | null>(null)
  const [shelfLocations, setShelfLocations] = useState<{ location_display_code: string; quantity: number }[]>([])
  const [selectedStatus, setSelectedStatus] = useState('')
  const [trackingUrl, setTrackingUrl] = useState('')
  const [manualInput, setManualInput] = useState('')
  const toast = useActionToast()
  const [errorMsg, setErrorMsg] = useState('')
  const [doneStatus, setDoneStatus] = useState<NextStatus | ''>('')
  const canWrite = useCanWrite('quick_scan:write')

  // Bumped by a live refresh: the shelf stock reloads, a failed answer keeps what is shown.
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1), !!product)
  useEffect(() => {
    if (!product) {
      setShelfLocations([])
      return
    }
    const quiet = liveTick > 0
    const params = new URLSearchParams({ product_id: product.product_id })
    if (product.variant_id) params.set('variant_id', product.variant_id)
    fetch(`/api/admin/shelving/stock?${params}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => (d || !quiet) && setShelfLocations(d?.locations ?? []))
      .catch(() => !quiet && setShelfLocations([]))
  }, [product, liveTick])

  async function handleScanResult(text: string) {
    const trimmed = text.trim()
    if (trimmed.startsWith('ORD-')) {
      await lookupOrder(trimmed)
    } else {
      await lookupProduct(trimmed)
    }
  }

  async function lookupOrder(orderNumber: string) {
    setStage('looking_up')
    try {
      const res = await fetch(`/api/admin/orders/by-number?q=${encodeURIComponent(orderNumber.trim())}`)
      if (res.status === 404) {
        setStage('not_found')
        return
      }
      if (!res.ok) throw new Error('Lookup failed')
      const data = await res.json()
      setOrder(data.order)
      setStage('found_order')
    } catch {
      setErrorMsg(t('scan.orderLookupFailed'))
      setStage('error')
    }
  }

  async function lookupProduct(code: string) {
    setStage('looking_up')
    try {
      const sku = await toResolvableCode(code)
      const res = await fetch(`/api/admin/products/by-sku?q=${encodeURIComponent(sku)}`)
      const data = await res.json()
      if (res.status === 404) {
        setStage('not_found')
        return
      }
      if (!res.ok) throw new Error(data.error || t('scan.serverError', { status: res.status }))
      setProduct(data.item)
      setStage('found_product')
    } catch (e: any) {
      setErrorMsg(e.message || t('scan.productLookupFailed'))
      setStage('error')
    }
  }

  function startCamera() {
    setOrder(null)
    setProduct(null)
    setSelectedStatus('')
    setTrackingUrl('')
    setErrorMsg('')
    setStage('scanning')
  }

  async function selectStatus(s: NextStatus) {
    setSelectedStatus(s)
    if (s === 'shipped') {
      setTrackingUrl('')
      setStage('shipping')
      return
    }
    setStage('updating')
    try {
      const body: Record<string, string> = { status: s, payment_status: order!.payment_status }
      const res = await fetch(`/api/orders/${order!.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      })
      let d: any = {}
      try {
        d = await res.json()
      } catch {}
      if (!res.ok) throw new Error(d.error || t('scan.serverError', { status: res.status }))
      setDoneStatus(s)
      // i18n-keys: admin.commerce.scan.marked.*
      toast.success(t(`scan.marked.${s}`, { number: order!.order_number }))
      setStage('done')
    } catch (e: any) {
      setErrorMsg(e.message || t('scan.updateFailed'))
      toast.error(e.message || t('scan.updateFailed'))
      setStage('error')
    }
  }

  async function confirmShipped() {
    if (!order || !trackingUrl.trim()) return
    setStage('updating')
    try {
      const body: Record<string, string> = {
        status: 'shipped',
        payment_status: order.payment_status,
      }
      if (trackingUrl.trim()) body.tracking_url = trackingUrl.trim()
      const res = await fetch(`/api/orders/${order.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      })
      let d: any = {}
      try {
        d = await res.json()
      } catch {}
      if (!res.ok) throw new Error(d.error || t('scan.serverError', { status: res.status }))
      setDoneStatus('shipped')
      toast.success(t('scan.marked.shipped', { number: order.order_number }))
      setStage('done')
    } catch (e: any) {
      setErrorMsg(e.message || t('scan.updateFailed'))
      toast.error(e.message || t('scan.updateFailed'))
      setStage('error')
    }
  }

  function reset() {
    setStage('idle')
    setOrder(null)
    setProduct(null)
    setSelectedStatus('')
    setTrackingUrl('')
    setManualInput('')
    setErrorMsg('')
    setDoneStatus('')
  }

  const nextStatuses = order ? (VALID_TRANSITIONS[order.status] ?? []) : []

  const incGst = product
    ? Number(((product.base_price || 0) * (1 + (product.gst_percentage || 0) / 100)).toFixed(2))
    : 0
  const mrpIncGst =
    product && product.mrp > 0 ? Number((product.mrp * (1 + (product.gst_percentage || 0) / 100)).toFixed(2)) : null

  return (
    <div className="h-full bg-surface text-foreground flex flex-col">
      {stage === 'idle' && (
        <div className="flex flex-col items-center justify-center flex-1 gap-6 p-8">
          <div className="w-20 h-20 rounded-2xl bg-secondary-500/20 flex items-center justify-center">
            <svg
              className="w-10 h-10 text-secondary-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3.75 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 013.75 9.375v-4.5zM3.75 14.625c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5a1.125 1.125 0 01-1.125-1.125v-4.5zM13.5 4.875c0-.621.504-1.125 1.125-1.125h4.5c.621 0 1.125.504 1.125 1.125v4.5c0 .621-.504 1.125-1.125 1.125h-4.5A1.125 1.125 0 0113.5 9.375v-4.5z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6.75 6.75h.75v.75h-.75v-.75zM6.75 16.5h.75v.75h-.75v-.75zM16.5 6.75h.75v.75h-.75v-.75zM13.5 13.5h.75v.75h-.75v-.75zM13.5 19.5h.75v.75h-.75v-.75zM19.5 13.5h.75v.75h-.75v-.75zM19.5 19.5h.75v.75h-.75v-.75zM16.5 16.5h.75v.75h-.75v-.75z"
              />
            </svg>
          </div>
          <button
            onClick={startCamera}
            data-tour="scan.start"
            className="w-full max-w-xs py-4 bg-secondary-500 hover:bg-secondary-600 active:bg-secondary-700 text-white font-semibold rounded-2xl text-lg transition-colors"
          >
            {t('scan.start')}
          </button>
          <button
            onClick={() => setStage('unsupported')}
            data-tour="scan.manual"
            className="text-sm text-foreground-muted hover:text-foreground transition-colors"
          >
            {t('scan.enterManually')}
          </button>
        </div>
      )}

      {stage === 'scanning' && (
        <div className="relative flex flex-1 flex-col bg-black">
          <button onClick={reset} aria-label={t('scan.closeScanner')} title={t('scan.closeScanner')} className="absolute right-3 top-3 z-10 inline-flex h-8 w-8 hit-44 items-center justify-center rounded-full bg-black/60 text-white">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
          <ScannerViewport onCode={handleScanResult} className="min-h-[60dvh] flex-1" hint={t('scan.hint')} />
        </div>
      )}

      {stage === 'looking_up' && (
        <div className="flex flex-col items-center justify-center flex-1 gap-4 p-8">
          <div className="w-12 h-12 border-4 border-secondary-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-foreground-muted">{t('scan.lookingUp')}</p>
        </div>
      )}

      {stage === 'unsupported' && (
        <div className="flex flex-col flex-1 p-4 sm:p-6 gap-4">
          <div className="flex items-center gap-3 mb-2">
            <button onClick={reset} className="-ml-2 p-2 text-foreground-muted hover:text-foreground">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 className="text-lg font-semibold">{t('scan.manual.title')}</h2>
          </div>
          <p className="text-foreground-muted text-sm">{t('scan.manual.help')}</p>
          <input
            type="text"
            placeholder={t('scan.manual.placeholder')}
            value={manualInput}
            onChange={e => setManualInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && manualInput.trim() && lookupOrder(manualInput)}
            className="field-md w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
            autoFocus
          />
          <button
            onClick={() => lookupOrder(manualInput)}
            disabled={!manualInput.trim()}
            className="w-full py-3.5 bg-secondary-500 hover:bg-secondary-600 disabled:opacity-40 text-white font-semibold rounded-xl transition-colors"
          >
            {t('scan.manual.lookUp')}
          </button>
        </div>
      )}

      {stage === 'not_found' && (
        <div className="flex flex-col items-center justify-center flex-1 gap-5 p-8 text-center">
          <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center">
            <svg className="w-8 h-8 text-red-600 dark:text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
              />
            </svg>
          </div>
          <div>
            <p className="text-lg font-semibold text-foreground">{t('scan.notFound.title')}</p>
            <p className="text-foreground-muted text-sm mt-1">{t('scan.notFound.body')}</p>
          </div>
          <button
            onClick={reset}
            className="w-full max-w-xs py-3.5 bg-surface-secondary hover:bg-border-default text-foreground font-semibold rounded-xl transition-colors"
          >
            {t('scan.tryAgain')}
          </button>
        </div>
      )}

      {stage === 'found_order' && order && (
        <div className="flex flex-col flex-1 p-4 sm:p-6 gap-5 overflow-y-auto">
          <div className="flex items-center gap-3">
            <button onClick={reset} className="-ml-2 p-2 text-foreground-muted hover:text-foreground">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 className="text-lg font-semibold">{t('scan.order.found')}</h2>
          </div>

          <div className="rounded-2xl border border-border-default bg-surface-elevated p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs text-foreground-muted mb-0.5">{t('scan.order.number')}</p>
                <p className="font-mono font-semibold text-foreground [overflow-wrap:anywhere]">#{order.order_number}</p>
              </div>
              <span
                className={`shrink-0 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${STATUS_COLORS[order.status] || 'bg-surface-secondary text-foreground-secondary'}`}
              >
                {statusLabel(order.status)}
              </span>
            </div>
            <div>
              <p className="text-xs text-foreground-muted mb-0.5">{t('scan.order.customer')}</p>
              <p className="text-foreground">{order.customer_name || '—'}</p>
            </div>
          </div>

          {nextStatuses.length === 0 || !canWrite ? (
            <div className="rounded-2xl border border-border-default bg-surface-elevated p-4 text-center text-foreground-muted text-sm">
              {t('scan.order.noUpdates')}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-sm text-foreground-muted">{t('scan.order.updateTo')}</p>
              {nextStatuses.map(s => (
                <button
                  key={s}
                  onClick={() => selectStatus(s)}
                  className={`w-full py-4 rounded-2xl font-semibold transition-colors text-base ${
                    selectedStatus === s
                      ? 'bg-secondary-500 text-white ring-2 ring-secondary-400'
                      : 'bg-surface-secondary text-foreground hover:bg-border-default active:bg-border-secondary'
                  }`}
                >
                  {/* i18n-keys: admin.commerce.scan.markAs.* */}
                  {t(`scan.markAs.${s}`)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {stage === 'found_product' && product && (
        <div className="flex flex-col flex-1 p-4 sm:p-6 gap-5 overflow-y-auto">
          <div className="flex items-center gap-3">
            <button onClick={reset} className="-ml-2 p-2 text-foreground-muted hover:text-foreground">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <h2 className="text-lg font-semibold">{t('scan.product.title')}</h2>
          </div>

          <div className="rounded-2xl border border-border-default bg-surface-elevated overflow-hidden">
            {product.image_url && (
              <div className="w-full h-48 bg-surface-secondary flex items-center justify-center overflow-hidden">
                <img src={product.image_url} alt={product.name} className="w-full h-full object-contain" />
              </div>
            )}
            <div className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground text-base leading-snug break-words">{product.name}</p>
                  {product.variant_name && <p className="text-foreground-muted text-sm mt-0.5">{product.variant_name}</p>}
                </div>
                <span className={`shrink-0 ${badgeCls(product.is_active ? 'green' : 'red')}`}>
                  {product.is_active ? tc('status.active') : tc('status.inactive')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-surface-secondary rounded-xl p-3">
                  {/* i18n-ignore */}
                  <p className="text-xs text-foreground-muted mb-0.5">SKU</p>
                  <p className="font-mono text-sm text-foreground break-all inline-flex items-center gap-1">
                    {product.sku}
                    {product.sku && <CopySku sku={product.sku} className="text-foreground-muted hover:text-foreground" />}
                  </p>
                </div>
                <div className="bg-surface-secondary rounded-xl p-3">
                  <p className="text-xs text-foreground-muted mb-1">{t('scan.product.stock')}</p>
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-foreground-muted">{t('scan.product.inventory')}</span>
                    <span
                      className={`text-sm font-semibold ${product.inventory_quantity === 0 ? 'text-red-600 dark:text-red-400' : product.inventory_quantity <= 5 ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'}`}
                    >
                      {product.inventory_quantity}
                    </span>
                  </div>
                  <div className="flex justify-between items-center mt-1">
                    <span className="text-xs text-foreground-muted">{t('scan.product.listed')}</span>
                    <span className="text-sm text-foreground-secondary">{product.stock_status || '—'}</span>
                  </div>
                </div>
              </div>

              <div className="bg-surface-secondary rounded-xl p-3 space-y-1.5">
                <p className="text-xs text-foreground-muted mb-1">{t('scan.product.pricing')}</p>
                {mrpIncGst && mrpIncGst !== incGst && (
                  <div className="flex justify-between items-center">
                    {/* i18n-ignore */}
                    <span className="text-xs text-foreground-muted">MRP</span>
                    <span className="text-sm text-foreground-muted line-through">{fmt2(mrpIncGst)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span className="text-xs text-foreground-muted">{t('scan.product.sellingPrice')}</span>
                  <span className="text-base font-bold text-secondary-400">{fmt2(incGst)}</span>
                </div>
                {product.gst_percentage > 0 && (
                  <div className="flex justify-between items-center border-t border-border-default pt-1.5">
                    <span className="text-xs text-foreground-muted">{t('scan.product.exGst', { rate: product.gst_percentage })}</span>
                    <span className="text-xs text-foreground-muted">{fmt2(product.base_price)}</span>
                  </div>
                )}
              </div>

              {(product.brand_name || product.category_name) && (
                <div className="grid grid-cols-2 gap-3">
                  {product.brand_name && (
                    <div className="bg-surface-secondary rounded-xl p-3">
                      <p className="text-xs text-foreground-muted mb-0.5">{t('scan.product.brand')}</p>
                      <p className="text-sm text-foreground">{product.brand_name}</p>
                    </div>
                  )}
                  {product.category_name && (
                    <div className="bg-surface-secondary rounded-xl p-3">
                      <p className="text-xs text-foreground-muted mb-0.5">{t('scan.product.category')}</p>
                      <p className="text-sm text-foreground">{product.category_name}</p>
                    </div>
                  )}
                </div>
              )}

              {product.gtin && (
                <div className="bg-surface-secondary rounded-xl p-3">
                  <p className="text-xs text-foreground-muted mb-0.5">{t('scan.product.gtin')}</p>
                  <p className="font-mono text-sm text-foreground">{product.gtin}</p>
                </div>
              )}

              <div className="bg-surface-secondary rounded-xl p-3">
                <p className="text-xs text-foreground-muted mb-2">{t('scan.product.shelfLocations')}</p>
                {shelfLocations.length === 0 ? (
                  <p className="text-xs text-foreground-muted italic">{t('scan.product.noShelf')}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {shelfLocations.map(l => (
                      <div
                        key={l.location_display_code}
                        className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface text-xs"
                      >
                        <span className="font-mono text-foreground">{l.location_display_code}</span>
                        <span className="text-foreground-muted">·</span>
                        <span className="font-semibold text-secondary-400">{fmtQty(l.quantity)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <button
            onClick={startCamera}
            className="w-full py-4 bg-secondary-500 hover:bg-secondary-600 active:bg-secondary-700 text-white font-semibold rounded-2xl text-base transition-colors"
          >
            {t('scan.scanNext')}
          </button>
        </div>
      )}

      <Sheet
        open={stage === 'shipping' && !!order}
        onClose={() => setStage('found_order')}
        title={t('scan.markAs.shipped')}
        description={order ? `#${order.order_number}` : undefined}
        footer={
          <>
            <button type="button" onClick={() => setStage('found_order')} className="control-md text-foreground-secondary hover:text-foreground">
              {tc('actions.cancel')}
            </button>
            <button type="button" onClick={confirmShipped} disabled={!trackingUrl.trim()} className="control-md bg-accent-500 font-semibold text-white hover:bg-accent-600 disabled:opacity-40">
              {t('scan.confirmShipped')}
            </button>
          </>
        }
      >
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-foreground-secondary">
            {t('scan.trackingUrl')} <span className="text-red-500">*</span>
          </label>
          {/* i18n-ignore */}
          <TextInput type="url" placeholder="https://track.delhivery.com/..." value={trackingUrl} onChange={e => setTrackingUrl(e.target.value)} autoFocus />
        </div>
      </Sheet>

      {stage === 'updating' && (
        <div className="flex flex-col items-center justify-center flex-1 gap-4 p-8">
          <div className="w-12 h-12 border-4 border-secondary-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-foreground-muted">{t('scan.updatingOrder')}</p>
        </div>
      )}

      {stage === 'done' && order && (
        <div className="flex flex-col items-center justify-center flex-1 gap-6 p-8 text-center">
          <div className="w-20 h-20 rounded-full bg-green-500/20 flex items-center justify-center">
            <svg
              className="w-10 h-10 text-green-600 dark:text-green-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          </div>
          <div>
            <p className="text-2xl font-bold text-foreground">{t('scan.done')}</p>
            <p className="text-foreground-secondary mt-2 [overflow-wrap:anywhere]">
              <span className="font-mono">#{order.order_number}</span>
            </p>
            <p className="text-foreground-muted text-sm mt-1">
              {/* i18n-keys: admin.commerce.scan.updatedTo.* */}
              {doneStatus &&
                t.rich(`scan.updatedTo.${doneStatus}`, {
                  b: chunks => <span className="font-semibold text-green-600 dark:text-green-400">{chunks}</span>,
                })}
            </p>
          </div>
          <button
            onClick={reset}
            className="w-full max-w-xs py-4 bg-secondary-500 hover:bg-secondary-600 text-white font-semibold rounded-2xl text-lg transition-colors"
          >
            {t('scan.scanNext')}
          </button>
        </div>
      )}

      {stage === 'error' && (
        <div className="flex flex-col items-center justify-center flex-1 gap-5 p-8 text-center">
          <div className="w-16 h-16 rounded-full bg-red-500/20 flex items-center justify-center">
            <svg className="w-8 h-8 text-red-600 dark:text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m9.303 3.376c.866 1.5-.217 3.374-1.948 3.374H4.645c-1.73 0-2.813-1.874-1.948-3.374L10.05 3.378c.866-1.5 3.032-1.5 3.898 0L21.303 16.126zM12 15.75h.007v.008H12v-.008z"
              />
            </svg>
          </div>
          <div>
            <p className="text-lg font-semibold text-foreground">{t('scan.somethingWrong')}</p>
            <p className="[overflow-wrap:anywhere] text-foreground-muted text-sm mt-1">{errorMsg}</p>
          </div>
          <button
            onClick={reset}
            className="w-full max-w-xs py-3.5 bg-surface-secondary hover:bg-border-default text-foreground font-semibold rounded-xl transition-colors"
          >
            {t('scan.tryAgain')}
          </button>
        </div>
      )}
    </div>
  )
}

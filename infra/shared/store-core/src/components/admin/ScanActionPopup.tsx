'use client'

import { useState, useEffect, useCallback } from 'react'
import { useSearchParams, useRouter, usePathname } from 'next/navigation'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { hasScope } from '@/lib/auth/scopes'
import { ap } from '@/lib/shared/admin-path'

interface ScannedProduct {
  product_id: string
  variant_id: string | null
  name: string
  variant_name: string | null
  sku: string
  base_price: number | null
  /** Its options cost differently: the price is the lowest of them. */
  price_varies?: boolean
  mrp: number | null
  inventory_quantity: number | null
  brand_name: string | null
}

export default function ScanActionPopup({ role, scopes, host }: { role: string; scopes: string[]; host: string }) {
  const t = useTranslations('admin.commerce')
  const india = useStoreIsIndia()
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const money = (n: number | null) => (n == null ? '—' : f.money(Number(n)))
  const searchParams = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()

  const pid = searchParams.get('scan_pid') || ''
  const vid = searchParams.get('scan_vid') || ''
  const sku = searchParams.get('scan_sku') || ''
  const active = !!(pid || sku)

  const [product, setProduct] = useState<ScannedProduct | null>(null)
  const [loading, setLoading] = useState(false)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    if (!active) {
      setProduct(null)
      setNotFound(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setNotFound(false)
    setProduct(null)
    const params = new URLSearchParams()
    if (pid) params.set('pid', pid)
    if (vid) params.set('vid', vid)
    if (sku) params.set('sku', sku)
    fetch(`/api/admin/scan/product?${params.toString()}`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        if (cancelled) return
        if (d.product) setProduct(d.product)
        else setNotFound(true)
      })
      .catch(() => {
        if (!cancelled) setNotFound(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, vid, sku, active])

  const close = useCallback(() => {
    const params = new URLSearchParams(searchParams.toString())
    params.delete('scan_pid')
    params.delete('scan_vid')
    params.delete('scan_sku')
    const qs = params.toString()
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
  }, [searchParams, router, pathname])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, close])

  if (!active || typeof document === 'undefined') return null

  const q = product ? new URLSearchParams({ product: product.product_id }) : new URLSearchParams()
  if (product?.variant_id) q.set('variant', product.variant_id)
  const pq = q.toString()

  const actions: { label: string; scope: string; path: string; d: string }[] = product
    ? [
        {
          label: t('shared.scanPopup.actions.newCashSale'),
          scope: 'invoices:write',
          path: `/admin/cash-sale?${pq}`,
          d: 'M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z',
        },
        {
          label: t('shared.scanPopup.actions.newInvoice'),
          scope: 'invoices:write',
          path: `/admin/invoices?view=edit&${pq}`,
          d: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
        },
        {
          label: t('shared.scanPopup.actions.newQuotation'),
          scope: 'quotations:write',
          path: `/admin/quotations?view=editor&${pq}`,
          d: 'M8 7v8a2 2 0 002 2h6M8 7V5a2 2 0 012-2h4.586a1 1 0 01.707.293l4.414 4.414a1 1 0 01.293.707V15a2 2 0 01-2 2h-2M8 7H6a2 2 0 00-2 2v10a2 2 0 002 2h8a2 2 0 002-2v-2',
        },
        {
          label: t('shared.scanPopup.actions.newPo'),
          scope: 'inventory:write',
          path: `/admin/purchase-orders/new?${pq}`,
          d: 'M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4',
        },
        {
          label: t('shared.scanPopup.actions.editProduct'),
          scope: 'products:write',
          path: `/admin/products/${product.product_id}/edit`,
          d: 'M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z',
        },
        {
          label: t('shared.scanPopup.actions.viewStock'),
          scope: 'inventory:read',
          path: `/admin/inventory?tab=ledger&ledger_search=${encodeURIComponent(product.sku)}`,
          d: 'M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4',
        },
      ].filter(a => hasScope(role, scopes, a.scope))
    : []

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-start justify-center p-4 sm:pt-16 bg-black/50" onClick={close}>
      <div
        className="w-full max-w-md max-h-full overflow-y-auto bg-surface-elevated rounded-2xl shadow-2xl border border-border-default"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-border-default">
          <p className="text-xs font-semibold uppercase tracking-wide text-orange-600 dark:text-orange-400">
            {t('shared.scanPopup.title')}
          </p>
          <button
            type="button"
            onClick={close}
            className="w-7 max-md:w-control h-7 max-md:h-control flex items-center justify-center rounded-lg text-foreground-muted hover:text-foreground hover:bg-surface-secondary transition-colors"
            aria-label={tc('actions.close')}
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="p-5">
          {loading ? (
            <p className="text-sm text-foreground-muted text-center py-6">{t('shared.scanPopup.loading')}</p>
          ) : notFound || !product ? (
            <p className="text-sm text-foreground-muted text-center py-6">{t('shared.scanPopup.notFound')}</p>
          ) : (
            <>
              <h2 className="text-base font-bold text-foreground leading-tight break-words">{product.name}</h2>
              {product.variant_name && <p className="text-sm text-foreground-secondary break-words">{product.variant_name}</p>}
              <p className="text-xs text-foreground-muted font-mono mt-1 [overflow-wrap:anywhere]">
                {product.sku}
                {product.brand_name ? ` · ${product.brand_name}` : ''}
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center [overflow-wrap:anywhere]">
                <div>
                  <p className="text-[11px] text-foreground-muted">{t('shared.scanPopup.price')}</p>
                  <p className="text-sm font-semibold text-foreground">{product.price_varies ? t('products.abroad.fromPrice', { price: money(product.base_price) }) : money(product.base_price)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-foreground-muted">{india ? 'MRP' : t('scan.abroad.listPrice')}</p>
                  <p className="text-sm font-semibold text-foreground">{money(product.mrp)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-foreground-muted">{t('shared.scanPopup.inStock')}</p>
                  <p className="text-sm font-semibold text-foreground">{Number(product.inventory_quantity ?? 0)}</p>
                </div>
              </div>

              <div className="mt-5">
                <p className="text-sm font-semibold text-foreground mb-2">{t('shared.scanPopup.quickActions')}</p>
                {actions.length === 0 ? (
                  <p className="text-sm text-foreground-muted py-3 text-center">
                    {t('shared.scanPopup.noPermission')}
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-2.5">
                    {actions.map(a => (
                      <a
                        key={a.label}
                        href={ap(a.path, host)}
                        className="flex flex-col items-center justify-center gap-1.5 py-3 px-1 rounded-xl border-2 border-border-default hover:border-orange-400 hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors text-center"
                      >
                        <svg
                          className="w-5 h-5 text-orange-500"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={1.8}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d={a.d} />
                        </svg>
                        <span className="max-w-full text-[11px] font-medium text-foreground leading-tight [overflow-wrap:anywhere]">{a.label}</span>
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

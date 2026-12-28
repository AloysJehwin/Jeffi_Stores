'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useToast } from '@/contexts/ToastContext'
import { useAgentChanges } from '@/lib/client/agent-events'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { useActionToast } from '@/components/admin/kit'
import type { ShelfRow } from './product-view'

/** The product record; reloads (quietly: no skeleton, a failed answer keeps it) after a change, a live refresh
 *  or the assistant. */
export function useProduct(id: string) {
  const [product, setProduct] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback((quiet: boolean) => {
    if (!quiet) setLoading(true)
    fetch(`/api/admin/products/${id}?view=1`, { credentials: 'include' })
      .then(r => (quiet && !r.ok ? null : r.json()))
      .then(p => {
        if (quiet && (!p || p.error)) return
        setProduct(p)
        setLoading(false)
      })
      .catch(() => {
        if (!quiet) setLoading(false)
      })
  }, [id])
  const reload = useCallback(() => load(true), [load])

  useEffect(() => {
    load(false)
  }, [load])
  useAgentChanges(reload)

  return { product, loading, reload }
}

export type ShelfStock = { rows: ShelfRow[]; state: 'loading' | 'ready' | 'failed' }

/** Where the product lies; a failed refresh keeps what was read before. */
export function useShelfStock(id: string, enabled: boolean): ShelfStock {
  const [shelf, setShelf] = useState<ShelfStock>({ rows: [], state: 'loading' })
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1), enabled)
  useEffect(() => {
    if (!enabled) return
    const failed = () => !liveTick && setShelf({ rows: [], state: 'failed' })
    fetch(`/api/admin/shelving/stock?product_id=${id}`, { credentials: 'include' })
      .then(r => (r.ok ? r.json() : null))
      .then(d => (d ? setShelf({ rows: d.locations ?? [], state: 'ready' }) : failed()))
      .catch(failed)
  }, [id, enabled, liveTick])
  return shelf
}

/** Optimistic active/inactive switches for variant and sub-variant rows. */
export function useStatusToggles() {
  const { showToast } = useToast()
  const t = useTranslations('admin.commerce')
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState<string | null>(null)

  const toggle = async (rowId: string, url: string, next: boolean) => {
    setBusy(rowId)
    setOverrides(prev => ({ ...prev, [rowId]: next }))
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: next }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || t('products.errors.updateStatus'))
      }
    } catch (err: any) {
      setOverrides(prev => ({ ...prev, [rowId]: !next }))
      showToast(err.message, 'error')
    } finally {
      setBusy(null)
    }
  }

  return { overrides, busy, toggle }
}

// Surface a stock-assignment failure stashed by the edit form during publish
// (the publish redirected here, so the error couldn't be shown on the form).
export function useBootstrapStockNotice(id: string) {
  const toast = useActionToast()
  const t = useTranslations('admin.commerce')
  useEffect(() => {
    try {
      const msg = sessionStorage.getItem('bootstrap_stock_error')
      if (msg) {
        toast.warning(t('products.view.stockNotAssigned', { error: msg }))
        sessionStorage.removeItem('bootstrap_stock_error')
      }
    } catch {
      /* ignore */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
}

/** Supplier prices and purchase history, fetched the first time the card opens. */
export function useSupplierDetails(productId: string) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const load = () => {
    if (loaded) return
    setLoading(true)
    fetch(`/api/admin/products/${productId}/supplier-details`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => {
        setData(d)
        setLoaded(true)
      })
      .catch(() => setLoaded(true))
      .finally(() => setLoading(false))
  }

  return { data, loading, loaded, load }
}

export function useEnrichment(productId: string) {
  // undefined: loading · null: none
  const [item, setItem] = useState<any | null | undefined>(undefined)
  useEffect(() => {
    fetch(`/api/admin/catalog-enrichment/by-product/${productId}`, { credentials: 'include' })
      .then(r => r.json())
      .then(d => setItem(d.item ?? null))
      .catch(() => setItem(null))
  }, [productId])
  return [item, setItem] as const
}

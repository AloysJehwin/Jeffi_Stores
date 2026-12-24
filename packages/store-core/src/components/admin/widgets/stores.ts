'use client'

import { useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { signLabel } from '@/components/admin/kit/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { AreaLayout, CatalogMeta, WidgetQuery, WidgetResult } from '@/lib/dashboards/types'

// Client stores for custom dashboards: the saved layouts (fetched once per tab, cached in localStorage so a
// customised page does not flash its defaults) and the caller's catalog.

const LAYOUTS = '/api/admin/analytics/layouts'
const CACHE_KEY = 'jeffi.widget-layouts.v1'

const call = api

// ── Layouts ──

export interface LayoutState {
  loaded: boolean
  mine: Record<string, AreaLayout>
  store: Record<string, AreaLayout>
  canPublish: boolean
}

const EMPTY: LayoutState = { loaded: false, mine: {}, store: {}, canPublish: false }
let layouts: LayoutState = EMPTY
let started = false
const subs = new Set<() => void>()

function emit(next: LayoutState) {
  layouts = next
  subs.forEach((f) => f())
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ mine: next.mine, store: next.store }))
  } catch {}
}

function start() {
  if (started || typeof window === 'undefined') return
  started = true
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    if (c && typeof c === 'object') layouts = { ...layouts, mine: c.mine ?? {}, store: c.store ?? {} }
  } catch {}
  call<Omit<LayoutState, 'loaded'>>(LAYOUTS)
    .then(({ ok, data }) => emit(ok ? { loaded: true, mine: data.mine ?? {}, store: data.store ?? {}, canPublish: !!data.canPublish } : { ...layouts, loaded: true }))
    .catch(() => emit({ ...layouts, loaded: true }))
}

// Subscribing starts the fetch, so server renders never do; React re-reads the snapshot after subscribing.
const subscribe = (f: () => void) => {
  subs.add(f)
  start()
  return () => subs.delete(f)
}

export function useLayouts(): LayoutState {
  return useSyncExternalStore(subscribe, () => layouts, () => EMPTY)
}

/** The layout an area shows: mine, else the store default, else null (the built-in one). */
export const layoutFor = (s: LayoutState, area: string): { layout: AreaLayout | null; from: 'mine' | 'store' | null } =>
  s.mine[area] ? { layout: s.mine[area], from: 'mine' } : s.store[area] ? { layout: s.store[area], from: 'store' } : { layout: null, from: null }

export async function saveMyLayout(area: string, layout: AreaLayout): Promise<string | null> {
  const prev = layouts
  emit({ ...layouts, mine: { ...layouts.mine, [area]: layout } })
  const { ok, data } = await call(LAYOUTS, { method: 'PUT', json: { area, layout } })
  if (!ok) emit(prev)
  return ok ? null : (data.error ?? 'error')
}

export async function resetMyLayout(area: string): Promise<string | null> {
  const prev = layouts
  const mine = { ...layouts.mine }
  delete mine[area]
  emit({ ...layouts, mine })
  const { ok, data } = await call(`${LAYOUTS}?area=${encodeURIComponent(area)}`, { method: 'DELETE' })
  if (!ok) emit(prev)
  return ok ? null : (data.error ?? 'error')
}

/** Publishes a layout as everyone's default for the area (null: back to the built-in one). */
export async function publishLayout(area: string, layout: AreaLayout | null): Promise<string | null> {
  const { ok, data } = layout
    ? await call(LAYOUTS, { method: 'PUT', json: { area, layout, store: true } })
    : await call(`${LAYOUTS}?area=${encodeURIComponent(area)}&store=1`, { method: 'DELETE' })
  if (ok) {
    const store = { ...layouts.store }
    if (layout) store[area] = layout
    else delete store[area]
    emit({ ...layouts, store })
  }
  return ok ? null : (data.error ?? 'error')
}

// ── Catalog ──

export interface CatalogState {
  catalog: CatalogMeta | null
  canShare: boolean
  canPublish: boolean
}

let catalog: CatalogState = { catalog: null, canShare: false, canPublish: false }
let catalogStarted = false
const catalogSubs = new Set<() => void>()
const NO_CATALOG: CatalogState = { catalog: null, canShare: false, canPublish: false }

/** The caller's catalog, fetched the first time an editor or a catalog widget needs it. */
function startCatalog() {
  if (catalogStarted || typeof window === 'undefined') return
  catalogStarted = true
  call<CatalogState>('/api/admin/analytics/catalog')
    .then(({ ok, data }) => {
      if (!ok) {
        catalogStarted = false
        return
      }
      catalog = { catalog: data.catalog, canShare: !!data.canShare, canPublish: !!data.canPublish }
      catalogSubs.forEach((f) => f())
    })
    .catch(() => {
      catalogStarted = false
    })
}

const subscribeCatalog = (f: () => void) => {
  catalogSubs.add(f)
  startCatalog()
  return () => catalogSubs.delete(f)
}

/** The caller's catalog, fetched the first time an editor or a catalog widget needs it. */
export function useCatalog(): CatalogState {
  return useSyncExternalStore(subscribeCatalog, () => catalog, () => NO_CATALOG)
}

// ── Queries ──

const cache = new Map<string, { at: number; p: Promise<{ result?: WidgetResult; error?: string }> }>()
const TTL = 60_000

/** One widget query; identical queries within a minute share the answer. */
export function runQuery(q: WidgetQuery): Promise<{ result?: WidgetResult; error?: string }> {
  const key = JSON.stringify(q)
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.p
  const p = call<{ result: WidgetResult }>('/api/admin/analytics/query', { method: 'POST', json: q }).then(({ ok, data }) =>
    ok ? { result: data.result } : { error: data.error ?? 'error' }
  )
  cache.set(key, { at: Date.now(), p })
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  p.then((r) => r.error && cache.delete(key))
  return p
}

// ── Labels ──

/** Names of measures, dimensions and dimension values; ids nobody translated show as written. */
export function useWidgetText() {
  const t = useTranslations('admin.analytics')
  // The order value bands are the same figures in the store's own money.
  const currency = useStoreConfig().region?.currency
  const has = (k: string) => t.has(k)
  return {
    t,
    measure: (id: string) => (has(`m.${id}`) ? t(`m.${id}`) : id),
    group: (g: string) => (has(`groups.${g}`) ? t(`groups.${g}`) : g),
    dim: (label: string) => (has(`dims.${label}`) ? t(`dims.${label}`) : label),
    value: (label: string, v: string) =>
      has(`values.${label}.${v}`) ? signLabel(t(`values.${label}.${v}`), currency) : v === 'true' ? t('yes') : v === 'false' ? t('no') : v,
  }
}

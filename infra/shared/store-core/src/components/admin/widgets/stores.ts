'use client'

import { createContext, useContext, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { signLabel } from '@/components/admin/kit/format'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { AreaLayout, CatalogMeta, WidgetQuery, WidgetResult } from '@/lib/dashboards/types'

// Client stores for custom dashboards: the saved layouts (fetched once per tab, cached in localStorage so a
// customised page does not flash its defaults) and the caller's catalog.

const CACHE_KEY = 'jeffi.widget-layouts.v1'

const call = api

// ── Host ──

/** The app whose pages these are: where it keeps the layouts, and whether it has a catalog of values to choose from. */
export interface WidgetHost {
  /** GET, PUT and DELETE as admin/analytics/layouts answers them. */
  layouts: string
  /** Without one a card keeps the page's own values; its name, look, size and place can change. */
  catalog: boolean
  /** Named boards of a section, as admin/analytics/dashboards keeps them; without it a section has none. */
  boards?: string
}

const STORE_ADMIN: WidgetHost = { layouts: '/api/admin/analytics/layouts', catalog: true, boards: '/api/admin/analytics/dashboards' }
export const WidgetHostContext = createContext<WidgetHost>(STORE_ADMIN)
export const useWidgetHost = () => useContext(WidgetHostContext)

// ── Layouts ──

export interface LayoutState {
  loaded: boolean
  mine: Record<string, AreaLayout>
  store: Record<string, AreaLayout>
  canPublish: boolean
}

const EMPTY: LayoutState = { loaded: false, mine: {}, store: {}, canPublish: false }

interface LayoutStore {
  get: () => LayoutState
  emit: (next: LayoutState) => void
  subscribe: (f: () => void) => () => void
}
const layoutStores = new Map<string, LayoutStore>()

/** One store per host, by its route. */
function layoutsOf({ layouts: url }: WidgetHost): LayoutStore {
  const made = layoutStores.get(url)
  if (made) return made
  const cacheKey = url === STORE_ADMIN.layouts ? CACHE_KEY : `${CACHE_KEY}:${url}`
  let state = EMPTY
  let started = false
  const subs = new Set<() => void>()
  const emit = (next: LayoutState) => {
    state = next
    subs.forEach((f) => f())
    try {
      localStorage.setItem(cacheKey, JSON.stringify({ mine: next.mine, store: next.store }))
    } catch {}
  }
  const start = () => {
    if (started || typeof window === 'undefined') return
    started = true
    try {
      const c = JSON.parse(localStorage.getItem(cacheKey) || 'null')
      if (c && typeof c === 'object') state = { ...state, mine: c.mine ?? {}, store: c.store ?? {} }
    } catch {}
    call<Omit<LayoutState, 'loaded'>>(url)
      .then(({ ok, data }) => emit(ok ? { loaded: true, mine: data.mine ?? {}, store: data.store ?? {}, canPublish: !!data.canPublish } : { ...state, loaded: true }))
      .catch(() => emit({ ...state, loaded: true }))
  }
  const store: LayoutStore = {
    get: () => state,
    emit,
    // Subscribing starts the fetch, so server renders never do; React re-reads the snapshot after subscribing.
    subscribe: (f) => {
      subs.add(f)
      start()
      return () => {
        subs.delete(f)
      }
    },
  }
  layoutStores.set(url, store)
  return store
}

export function useLayouts(): LayoutState {
  const store = layoutsOf(useWidgetHost())
  return useSyncExternalStore(store.subscribe, store.get, () => EMPTY)
}

/** The layout an area shows: mine, else the store default, else null (the built-in one). */
export const layoutFor = (s: LayoutState, area: string): { layout: AreaLayout | null; from: 'mine' | 'store' | null } =>
  s.mine[area] ? { layout: s.mine[area], from: 'mine' } : s.store[area] ? { layout: s.store[area], from: 'store' } : { layout: null, from: null }

export async function saveMyLayout(area: string, layout: AreaLayout, host: WidgetHost = STORE_ADMIN): Promise<string | null> {
  const { get, emit } = layoutsOf(host)
  const prev = get()
  emit({ ...prev, mine: { ...prev.mine, [area]: layout } })
  const { ok, data } = await call(host.layouts, { method: 'PUT', json: { area, layout } })
  if (!ok) emit(prev)
  return ok ? null : (data.error ?? 'error')
}

export async function resetMyLayout(area: string, host: WidgetHost = STORE_ADMIN): Promise<string | null> {
  const { get, emit } = layoutsOf(host)
  const prev = get()
  const mine = { ...prev.mine }
  delete mine[area]
  emit({ ...prev, mine })
  const { ok, data } = await call(`${host.layouts}?area=${encodeURIComponent(area)}`, { method: 'DELETE' })
  if (!ok) emit(prev)
  return ok ? null : (data.error ?? 'error')
}

/** Publishes a layout as everyone's default for the area (null: back to the built-in one). */
export async function publishLayout(area: string, layout: AreaLayout | null, host: WidgetHost = STORE_ADMIN): Promise<string | null> {
  const { get, emit } = layoutsOf(host)
  const { ok, data } = layout
    ? await call(host.layouts, { method: 'PUT', json: { area, layout, store: true } })
    : await call(`${host.layouts}?area=${encodeURIComponent(area)}&store=1`, { method: 'DELETE' })
  if (ok) {
    const store = { ...get().store }
    if (layout) store[area] = layout
    else delete store[area]
    emit({ ...get(), store })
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

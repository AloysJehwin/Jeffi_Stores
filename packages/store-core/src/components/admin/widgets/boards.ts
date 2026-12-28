'use client'

import { useSyncExternalStore } from 'react'
import { api } from '@/components/admin/kit/core'
import type { AreaLayout, DashboardAccess, DashboardDoc } from '@/lib/dashboards/types'
import { useWidgetHost, type WidgetHost } from './stores'

// Named boards of a page section (analytics dashboards with an area): listed once per tab; which one a section shows
// is kept in this browser. A host without a boards route, or a caller who may not read them, has none.

const ACTIVE_KEY = 'jeffi.widget-board.v1'

interface State {
  /** The list came and the caller may use boards. */
  on: boolean
  list: DashboardDoc[]
  /** Section → board shown there. */
  active: Record<string, string>
}

const OFF: State = { on: false, list: [], active: {} }

interface Store {
  url: string
  get: () => State
  emit: (next: State) => void
  subscribe: (f: () => void) => () => void
}
const stores = new Map<string, Store>()
const none: Store = { url: '', get: () => OFF, emit: () => {}, subscribe: () => () => {} }

function storeOf(host: WidgetHost): Store {
  const url = host.boards
  if (!url) return none
  const made = stores.get(url)
  if (made) return made
  let state = OFF
  let started = false
  const subs = new Set<() => void>()
  const emit = (next: State) => {
    state = next
    subs.forEach((f) => f())
    try {
      localStorage.setItem(ACTIVE_KEY, JSON.stringify(next.active))
    } catch {}
  }
  const start = () => {
    if (started || typeof window === 'undefined') return
    started = true
    let active: Record<string, string> = {}
    try {
      const a = JSON.parse(localStorage.getItem(ACTIVE_KEY) || 'null')
      if (a && typeof a === 'object') active = a
    } catch {}
    api<{ dashboards?: DashboardDoc[] }>(`${url}?pages=1`)
      .then(({ ok, data }) => {
        if (ok) emit({ on: true, list: data.dashboards ?? [], active })
      })
      .catch(() => {})
  }
  const store: Store = {
    url,
    get: () => state,
    emit,
    subscribe: (f) => {
      subs.add(f)
      start()
      return () => {
        subs.delete(f)
      }
    },
  }
  stores.set(url, store)
  return store
}

export interface Boards {
  on: boolean
  /** This section's boards. */
  list: DashboardDoc[]
  /** The board the section shows; null: its own cards. */
  active: DashboardDoc | null
}

export function useBoards(area: string): Boards {
  const store = storeOf(useWidgetHost())
  const s = useSyncExternalStore(store.subscribe, store.get, () => OFF)
  const list = s.list.filter((b) => b.area === area)
  return { on: s.on, list, active: list.find((b) => b.id === s.active[area]) ?? null }
}

/** The actions on boards, bound to this page's host. */
export function useBoardActions() {
  const store = storeOf(useWidgetHost())
  const put = (doc: DashboardDoc) => {
    const s = store.get()
    store.emit({ ...s, list: s.list.some((b) => b.id === doc.id) ? s.list.map((b) => (b.id === doc.id ? doc : b)) : [doc, ...s.list] })
  }
  const patch = async (id: string, json: { name?: string; layout?: AreaLayout; teamAccess?: DashboardAccess }) => {
    const { ok, data } = await api<{ dashboard?: DashboardDoc }>(`${store.url}/${id}`, { method: 'PATCH', json })
    if (ok && data.dashboard) put(data.dashboard)
    else if (ok) {
      const was = store.get().list.find((b) => b.id === id)
      if (was) put({ ...was, ...json, updatedAt: new Date().toISOString() } as DashboardDoc)
    }
    return ok ? null : (data.error ?? 'error')
  }
  const choose = (area: string, id: string | null) => {
    const s = store.get()
    const active = { ...s.active }
    if (id) active[area] = id
    else delete active[area]
    store.emit({ ...s, active })
  }
  return {
    choose,
    /** A new board of this section: from cards, a ready-made set or another board; it is then shown. */
    async create(area: string, input: { name: string; kind: 'kpis' | 'blocks'; layout?: AreaLayout; template?: string; copyOf?: string }): Promise<string | null> {
      const { ok, data } = await api<{ dashboard?: DashboardDoc }>(store.url, { method: 'POST', json: { ...input, area } })
      if (!ok || !data.dashboard) return data.error ?? 'error'
      put(data.dashboard)
      choose(area, data.dashboard.id)
      return null
    },
    save: (id: string, layout: AreaLayout) => patch(id, { layout }),
    rename: (id: string, name: string) => patch(id, { name }),
    share: (id: string, teamAccess: DashboardAccess) => patch(id, { teamAccess }),
    async remove(id: string): Promise<string | null> {
      const { ok, data } = await api(`${store.url}/${id}`, { method: 'DELETE' })
      if (!ok) return data.error ?? 'error'
      const s = store.get()
      store.emit({ ...s, list: s.list.filter((b) => b.id !== id), active: Object.fromEntries(Object.entries(s.active).filter(([, v]) => v !== id)) })
      return null
    },
  }
}

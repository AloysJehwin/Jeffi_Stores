'use client'

import { useEffect, useState } from 'react'
import { api } from '@/components/admin/kit/core'
import { WF_API } from '../types'

// Options a field reads from the server: GET <workflows>/options?load=<name>&<dependsOn key>=<value>. The names and the
// keys are the manifest's (`loadOptions`, `dependsOn`); the picker shows what comes back and asks again when a key changes.

export interface LoadedOption {
  value: string
  label: string
  hint?: string
  description?: string
  type?: string
  example?: string
}

const text = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

/** The route's rows, whatever it wraps them in: a bare array, or `options`, `items`, `rows` or `params`. A row's name is its value, name, key, slug or id. */
export function loadedRows(data: unknown): LoadedOption[] {
  const d = data as Record<string, unknown> | unknown[] | null
  const list = Array.isArray(d) ? d : [d?.options, d?.items, d?.rows, d?.params].find(Array.isArray)
  if (!Array.isArray(list)) return []
  return list.flatMap((row): LoadedOption[] => {
    if (typeof row === 'string') return [{ value: row, label: row }]
    if (!row || typeof row !== 'object') return []
    const r = row as Record<string, unknown>
    const value = text(r.value) || text(r.name) || text(r.key) || text(r.slug) || text(r.id)
    if (!value) return []
    const description = text(r.description) || undefined
    const hint = text(r.hint) || undefined
    const type = text(r.type) || undefined
    const example = text(r.example) || undefined
    return [{ value, label: text(r.label) || text(r.name) || value, ...(hint ? { hint } : {}), ...(description ? { description } : {}), ...(type ? { type } : {}), ...(example ? { example } : {}) }]
  })
}

const cache = new Map<string, { at: number; rows: Promise<LoadedOption[]> }>()
const TTL_MS = 30_000

function fetchRows(url: string): Promise<LoadedOption[]> {
  const hit = cache.get(url)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows
  const rows = api<unknown>(url).then(({ ok, data }) => {
    if (!ok) throw new Error('options')
    return loadedRows(data)
  })
  cache.set(url, { at: Date.now(), rows })
  rows.catch(() => cache.delete(url))
  return rows
}

export interface Loaded {
  options: LoadedOption[]
  loading: boolean
  failed: boolean
  /** A `dependsOn` field has no value yet, so nothing was asked. */
  waiting: boolean
}

/** The options of `load`, read again whenever one of the `dependsOn` values in `config` changes. Nothing is read while one of them is empty. */
export function useLoadedOptions(load: string | undefined, dependsOn: readonly string[] | undefined, config: Record<string, unknown> | undefined): Loaded {
  const params = (dependsOn ?? []).map(k => [k, config?.[k]] as const)
  const waiting = params.some(([, v]) => v === undefined || v === null || v === '' || typeof v === 'object')
  const url = load && !waiting ? `${WF_API}/options?${new URLSearchParams([['load', load], ...params.map(([k, v]) => [k, String(v)] as [string, string])]).toString()}` : ''
  const [state, setState] = useState<{ url: string; options: LoadedOption[]; failed: boolean } | null>(null)
  useEffect(() => {
    if (!url) return
    let live = true
    fetchRows(url).then(
      options => live && setState({ url, options, failed: false }),
      () => live && setState({ url, options: [], failed: true }),
    )
    return () => {
      live = false
    }
  }, [url])
  const current = url && state && state.url === url ? state : null
  return { options: current?.options ?? [], loading: !!url && !current, failed: !!current?.failed, waiting }
}

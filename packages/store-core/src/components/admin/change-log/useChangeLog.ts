'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAgentChanges } from '@/lib/client/agent-events'
import type { ChangeItem, ChangeLogPage } from '@/lib/admin/change-log'

export interface ChangeLogState {
  items: ChangeItem[]
  loading: boolean
  error: boolean
  hasMore: boolean
  loadingMore: boolean
  loadMore: () => void
  reload: () => void
}

/** A record's change log. `version` (the record's updated_at) refetches it after the page changes it. */
export function useChangeLog(
  kind: string,
  id: string,
  { fields, version, limit = 30, enabled = true }: { fields?: string[]; version?: unknown; limit?: number; enabled?: boolean } = {}
): ChangeLogState {
  const [items, setItems] = useState<ChangeItem[]>([])
  const [next, setNext] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(false)
  const seq = useRef(0)
  const fieldsKey = fields?.join(',') ?? ''

  const fetchPage = useCallback(
    async (before?: string): Promise<ChangeLogPage> => {
      const qs = new URLSearchParams({ kind, id, limit: String(limit) })
      if (fieldsKey) qs.set('fields', fieldsKey)
      if (before) qs.set('before', before)
      const res = await fetch(`/api/admin/change-log?${qs}`, { credentials: 'include' })
      if (!res.ok) throw new Error(String(res.status))
      return res.json()
    },
    [kind, id, limit, fieldsKey]
  )

  // The record whose log is on screen: reloading it again is quiet (no skeleton, older pages stay).
  const shown = useRef<string | null>(null)
  const count = useRef(0)
  count.current = items.length
  const key = `${kind}:${id}:${fieldsKey}:${limit}`

  const load = useCallback(
    (quiet: boolean) => {
      const n = ++seq.current
      if (!quiet) {
        setLoading(true)
        setError(false)
      }
      fetchPage()
        .then(page => {
          if (n !== seq.current) return
          shown.current = key
          if (quiet && count.current > page.items.length) {
            const ids = new Set(page.items.map(i => i.id))
            setItems(prev => [...page.items, ...prev.filter(p => !ids.has(p.id))])
          } else {
            setItems(page.items)
            setNext(page.next)
          }
          setError(false)
        })
        .catch(() => n === seq.current && !quiet && setError(true))
        .finally(() => n === seq.current && setLoading(false))
    },
    [fetchPage, key]
  )
  const reload = useCallback(() => load(false), [load])

  useEffect(() => {
    if (enabled) load(shown.current === key)
  }, [enabled, load, key, version])

  useAgentChanges(() => enabled && load(shown.current === key))

  const loadMore = useCallback(() => {
    if (!next || loadingMore) return
    const n = seq.current
    setLoadingMore(true)
    fetchPage(next)
      .then(page => {
        if (n !== seq.current) return
        setItems(prev => [...prev, ...page.items.filter(i => !prev.some(p => p.id === i.id))])
        setNext(page.next)
      })
      .catch(() => n === seq.current && setError(true))
      .finally(() => setLoadingMore(false))
  }, [next, loadingMore, fetchPage])

  return { items, loading, error, hasMore: !!next, loadingMore, loadMore, reload }
}

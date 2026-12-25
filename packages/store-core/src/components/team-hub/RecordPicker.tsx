'use client'

import { useEffect, useState } from 'react'
import { api } from '@/components/admin/kit'
import type { RecordHit, RecordKind } from '@/lib/team-hub/types'
import { KIND_META, recordKey } from './records'

/** Debounced `GET records/search`; q is empty-safe (no request, no hits). */
export function useRecordSearch(apiBase: string, q: string, kind: RecordKind | null = null, active = true) {
  const [hits, setHits] = useState<RecordHit[]>([])
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    const term = q.trim()
    if (!active || !term) {
      setHits([])
      setLoading(false)
      return
    }
    let live = true
    setLoading(true)
    const t = setTimeout(async () => {
      const r = await api<{ hits: RecordHit[] }>(`${apiBase}/records/search?q=${encodeURIComponent(term)}${kind ? `&kind=${kind}` : ''}`)
      if (!live) return
      setHits(r.ok ? r.data.hits ?? [] : [])
      setLoading(false)
    }, 150)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [apiBase, q, kind, active])
  return { hits, loading }
}

/** The result rows, shared by the dropdown and the inline `#` list. */
export function RecordResults({ hits, hi, loading, query, onPick, onHover, label = 'Records' }: { hits: RecordHit[]; hi: number; loading?: boolean; query: string; onPick: (h: RecordHit) => void; onHover?: (i: number) => void; label?: string }) {
  return (
    <ul role="listbox" aria-label={label} className="max-h-56 overflow-y-auto py-1">
      {hits.map((h, i) => {
        const Icon = KIND_META[h.kind].icon
        return (
          <li key={recordKey(h)} role="option" aria-selected={i === hi}>
            <button type="button" onMouseDown={e => e.preventDefault()} onMouseEnter={() => onHover?.(i)} onClick={() => onPick(h)} className={`flex w-full items-center gap-2.5 px-3 py-1.5 max-md:min-h-control text-start ${i === hi ? 'bg-surface-secondary' : ''}`}>
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-300">
                <Icon className="h-3.5 w-3.5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-foreground">{h.title}</span>
                <span className="block truncate text-[11px] text-foreground-muted">{[KIND_META[h.kind].label, h.subtitle].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
          </li>
        )
      })}
      {!hits.length && <li className="px-3 py-2.5 text-xs text-foreground-muted">{loading ? 'Searching' : query.trim() ? 'No matching records' : 'Type a number or a name'}</li>}
    </ul>
  )
}

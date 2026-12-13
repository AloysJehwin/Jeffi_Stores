'use client'

import { useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { api } from '@/components/admin/kit'
import type { RecordHit, RecordKind } from '@/lib/team-hub/types'
import { KIND_META, PICKER_KINDS, recordKey } from './records'
import { chipCls, softField } from './shared'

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
            <button type="button" onMouseDown={e => e.preventDefault()} onMouseEnter={() => onHover?.(i)} onClick={() => onPick(h)} className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left ${i === hi ? 'bg-surface-secondary' : ''}`}>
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

/** "Share a record": a field, kind chips and results in a dropdown above the composer. Not a modal. */
export default function RecordPicker({ apiBase, onPick, onClose }: { apiBase: string; onPick: (h: RecordHit) => void; onClose: () => void }) {
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<RecordKind | null>(null)
  const [hi, setHi] = useState(0)
  const { hits, loading } = useRecordSearch(apiBase, q, kind)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node) && !(e.target as Element).closest('[data-record-trigger]')) onClose()
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [onClose])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (hits.length) setHi(i => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (hits[hi]) onPick(hits[hi])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div ref={box} role="dialog" aria-label="Share a record" className="absolute bottom-full left-2 right-2 z-30 mb-1 overflow-hidden rounded-xl border border-border-default bg-surface-elevated shadow-xl sm:left-3 sm:right-auto sm:w-[26rem]">
      <div className="space-y-2 border-b border-border-default p-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls="team-record-results"
              aria-label="Search records"
              placeholder="Order number, customer, product"
              value={q}
              onChange={e => {
                setQ(e.target.value)
                setHi(0)
              }}
              onKeyDown={onKey}
              className={`${softField} pl-9`}
            />
          </div>
          <button type="button" aria-label="Close" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full text-foreground-muted hover:bg-surface-secondary">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div role="group" aria-label="Record type" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
          <button type="button" aria-pressed={kind === null} onClick={() => { setKind(null); setHi(0) }} className={chipCls(kind === null)}>
            All
          </button>
          {PICKER_KINDS.map(k => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setHi(0) }} className={chipCls(kind === k)}>
              {KIND_META[k].plural}
            </button>
          ))}
        </div>
      </div>
      <div id="team-record-results">
        <RecordResults hits={hits} hi={hi} loading={loading} query={q} onPick={onPick} onHover={setHi} />
      </div>
    </div>
  )
}

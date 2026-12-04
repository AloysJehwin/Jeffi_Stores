'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { inputCls } from '@/components/admin/kit/core'
import { CATEGORY_ICON, CATEGORY_LABEL, CATEGORY_STYLE, paletteEntries } from '../graph-utils'

const MAX_RESULTS = 40

/** Entries whose label, type or description holds every word typed, label matches first. */
export function searchNodes(entries: ReturnType<typeof paletteEntries>, query: string, skip: (type: string) => boolean = () => false) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hay = (e: (typeof entries)[number]) => `${e.label} ${e.type} ${e.description} ${e.category}`.toLowerCase()
  return entries
    .filter(e => !skip(e.type) && words.every(w => hay(e).includes(w)))
    .sort((a, b) => Number(b.label.toLowerCase().startsWith(words[0] ?? '')) - Number(a.label.toLowerCase().startsWith(words[0] ?? '')))
    .slice(0, MAX_RESULTS)
}

/**
 * Add a node by typing: the matches sit right under the field, arrows and Enter pick, Escape closes. `where` says what
 * picking does ("Add a node", "Insert on this connection").
 */
export default function NodeSearch({ where = 'Add a node', onPick, onClose, skip }: { where?: string; onPick: (type: string) => void; onClose: () => void; skip?: (type: string) => boolean }) {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const entries = useMemo(() => paletteEntries(), [])
  const list = useMemo(() => searchNodes(entries, q, skip), [entries, q, skip])
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => setAt(0), [q])
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) onClose()
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [onClose])

  return (
    <div ref={box} data-testid="node-search" className="nodrag absolute left-1/2 top-14 z-20 w-80 -translate-x-1/2 rounded-lg border border-border-default bg-surface-elevated p-2 shadow-lg">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" aria-hidden />
        <input
          autoFocus
          aria-label={where}
          role="combobox"
          aria-expanded
          aria-controls="node-search-list"
          className={`${inputCls} pl-8`}
          placeholder={`${where}… type to search`}
          value={q}
          onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') onClose()
            else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setAt(i => Math.min(list.length - 1, i + 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setAt(i => Math.max(0, i - 1))
            } else if (e.key === 'Enter' && list[at]) {
              e.preventDefault()
              onPick(list[at].type)
            }
          }}
        />
      </div>
      <ul id="node-search-list" role="listbox" className="mt-1 max-h-72 overflow-y-auto">
        {list.map((e, i) => {
          const Icon = CATEGORY_ICON[e.category]
          return (
            <li key={e.type} role="option" aria-selected={i === at}>
              <button type="button" onMouseEnter={() => setAt(i)} onClick={() => onPick(e.type)} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground ${i === at ? 'bg-surface-secondary' : ''}`}>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[e.category].tile}`}>
                  <Icon size={12} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.label}</span>
                  <span className="block truncate text-[11px] text-foreground-muted">{e.description}</span>
                </span>
                <span className="shrink-0 text-[10px] text-foreground-muted">{CATEGORY_LABEL[e.category]}</span>
              </button>
            </li>
          )
        })}
        {!list.length && <li className="px-2 py-1.5 text-xs text-foreground-muted">No node matches.</li>}
      </ul>
    </div>
  )
}

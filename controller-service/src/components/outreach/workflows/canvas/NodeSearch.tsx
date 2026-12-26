'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { TextInput } from '@/components/admin/kit/form'
import type { SubNodeKind } from '@controller/lib/outreach/workflows/node-manifest'
import { CATEGORY_STYLE, paletteEntries } from '../graph-utils'
import { iconFor } from '../node-icons'
import { useNodeText } from '../node-text'
import { dropOf, forSlot, listedIn, mainItems, paletteItems, searchItems, type PaletteDrop, type PaletteItem } from '../palette-model'

const MAX_RESULTS = 40

/** Entries whose label, type or description holds every word typed, label matches first. */
export function searchNodes(entries: ReturnType<typeof paletteEntries>, query: string, skip: (type: string) => boolean = () => false) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hay = (e: (typeof entries)[number]) => `${e.label} ${e.type} ${e.description} ${e.category} ${e.english.join(' ')}`.toLowerCase()
  return entries
    .filter(e => !skip(e.type) && words.every(w => hay(e).includes(w)))
    .sort((a, b) => Number(b.label.toLowerCase().startsWith(words[0] ?? '')) - Number(a.label.toLowerCase().startsWith(words[0] ?? '')))
    .slice(0, MAX_RESULTS)
}

/**
 * Add a node by typing: the matches sit right under the field, arrows and Enter pick, Escape closes. One match per action (an
 * app's operation), as in the palette. `where` says what picking does ("Add a node", "Insert on this connection"). With `slot`
 * the search is from a parent's connector: only what that connector takes (for Tool, every action that can be a tool).
 */
export default function NodeSearch({ where: picking, onPick, onClose, skip, slot, itemsMode }: { where?: string; onPick: (drop: PaletteDrop) => void; onClose: () => void; skip?: (item: PaletteItem) => boolean; slot?: SubNodeKind; itemsMode?: boolean }) {
  const tw = useTranslations('controller.workflows')
  const where = picking ?? tw('canvas.search.addNode')
  const words = useNodeText()
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const items = useMemo(() => (slot ? forSlot(paletteItems(words), slot) : mainItems(paletteItems(words))).filter(listedIn(itemsMode)), [words, slot, itemsMode])
  const list = useMemo(() => searchItems(items, q, skip, MAX_RESULTS), [items, q, skip])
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
    <div ref={box} data-testid="node-search" className="nodrag absolute left-1/2 top-14 z-20 w-80 max-w-[calc(100%-1.5rem)] -translate-x-1/2 rounded-lg border border-border-default bg-surface-elevated p-2 shadow-lg">
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-foreground-muted" aria-hidden />
        <TextInput
          autoFocus
          aria-label={where}
          role="combobox"
          aria-expanded
          aria-controls="node-search-list"
          className="ps-8"
          placeholder={tw('canvas.search.placeholder', { where })}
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
              onPick(dropOf(list[at]))
            }
          }}
        />
      </div>
      <ul id="node-search-list" role="listbox" className="mt-1 max-h-72 overflow-y-auto">
        {list.map((e, i) => {
          const Icon = iconFor(e.spec)
          return (
            <li key={e.id} role="option" aria-selected={i === at}>
              <button type="button" onMouseEnter={() => setAt(i)} onClick={() => onPick(dropOf(e))} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs text-foreground ${i === at ? 'bg-surface-secondary' : ''}`}>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[e.category].tile}`}>
                  <Icon size={12} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.title}</span>
                  <span className="block truncate text-[11px] text-foreground-muted">{e.description}</span>
                </span>
                <span className="shrink-0 text-[10px] text-foreground-muted">{tw(`categories.${e.category}`)}</span>
              </button>
            </li>
          )
        })}
        {!list.length && <li className="px-2 py-1.5 text-xs text-foreground-muted">{tw('canvas.search.noMatch')}</li>}
      </ul>
    </div>
  )
}

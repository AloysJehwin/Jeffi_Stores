'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { useDebounced } from '../board/use-debounced'

// A search field with its matches attached below (no modal picker): type, arrow through, Enter or click picks.

export interface SearchExtra {
  key: string
  node: ReactNode
  onPick: () => void
}

export interface SearchFieldProps<T> {
  /** The field's accessible name; also the placeholder unless one is given. */
  label: string
  placeholder?: string
  /** Matches for a query; called once typing pauses. */
  load: (q: string) => Promise<T[]>
  keyOf: (item: T) => string
  render: (item: T) => ReactNode
  onPick: (item: T) => void
  /** A last option built from the query, e.g. "Add label x". */
  extra?: (q: string) => SearchExtra | null
  emptyText: string
  autoFocus?: boolean
  /** Escape with the list closed, e.g. to close the form around the field. */
  onEscape?: () => void
  /** Fetch on focus with an empty query too (recent labels). */
  loadEmpty?: boolean
  /** Open the list above the field (a bar at the bottom of the screen). */
  up?: boolean
}

export default function SearchField<T>({ label, placeholder, load, keyOf, render, onPick, extra, emptyText, autoFocus, onEscape, loadEmpty, up }: SearchFieldProps<T>) {
  const listId = useId()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [hits, setHits] = useState<T[]>([])
  const [hi, setHi] = useState(0)
  const query = useDebounced(q.trim(), 250)
  const loadRef = useRef(load)
  loadRef.current = load
  const seq = useRef(0)

  useEffect(() => {
    if (!open || (!query && !loadEmpty)) {
      setHits([])
      return
    }
    const mine = ++seq.current
    loadRef
      .current(query)
      .then(list => mine === seq.current && setHits(list))
      .catch(() => mine === seq.current && setHits([]))
  }, [query, open, loadEmpty])

  const more = extra?.(q.trim()) ?? null
  const options: { key: string; node: ReactNode; pick: () => void }[] = [
    ...hits.map(h => ({ key: keyOf(h), node: render(h), pick: () => onPick(h) })),
    ...(more ? [{ key: more.key, node: more.node, pick: more.onPick }] : []),
  ]
  const shown = open && (!!q.trim() || (!!loadEmpty && options.length > 0))
  const choose = (i: number) => {
    const o = options[i]
    if (!o) return
    setQ('')
    setHits([])
    setHi(0)
    o.pick()
  }

  return (
    <div className="relative w-full">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden />
      <input
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={shown}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={shown && options[hi] ? `${listId}-${hi}` : undefined}
        autoFocus={autoFocus}
        value={q}
        placeholder={placeholder ?? label}
        onChange={e => {
          setQ(e.target.value)
          setOpen(true)
          setHi(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' && options.length) {
            e.preventDefault()
            setOpen(true)
            setHi(i => (i + 1) % options.length)
          } else if (e.key === 'ArrowUp' && options.length) {
            e.preventDefault()
            setHi(i => (i - 1 + options.length) % options.length)
          } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (shown) choose(hi)
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            if (shown) setOpen(false)
            else onEscape?.()
          }
        }}
        className="field-sm w-full border border-border-default bg-surface-elevated pl-8 pr-2 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500"
      />
      {shown && (
        <ul id={listId} role="listbox" aria-label={label} className={`absolute left-0 right-0 z-30 max-h-72 ${up ? 'bottom-full mb-1' : 'top-full mt-1'} overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-1 shadow-lg`}>
          {options.map((o, i) => (
            <li
              key={o.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === hi}
              // Keep focus in the field so the pick lands before the blur closes the list.
              onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => choose(i)}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${i === hi ? 'bg-surface-secondary' : ''}`}
            >
              {o.node}
            </li>
          ))}
          {!options.length && <li className="px-2 py-1.5 text-xs text-foreground-muted">{emptyText}</li>}
        </ul>
      )}
    </div>
  )
}

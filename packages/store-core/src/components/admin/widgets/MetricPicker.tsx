'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import type { CatalogMeasureMeta, CatalogMeta } from '@/lib/dashboards/types'
import { useWidgetText } from './stores'

// Search field with its list attached underneath: type to filter every metric the admin may use, grouped.

export function MetricPicker({
  catalog,
  value,
  onChange,
  only,
  ariaLabel,
}: {
  catalog: CatalogMeta
  value: string | undefined
  onChange: (id: string) => void
  /** Restrict to measures of these cubes (series that must share a dimension). */
  only?: string[]
  ariaLabel?: string
}) {
  const text = useWidgetText()
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const pool = catalog.measures.filter((m) => !only || only.includes(m.cube))
    const named = pool.map((m) => ({ m, name: text.measure(m.id), group: text.group(m.group) }))
    const hits = needle ? named.filter((x) => `${x.name} ${x.group} ${x.m.id}`.toLowerCase().includes(needle)) : named
    const order = new Map(catalog.groups.map((g, i) => [g, i]))
    return hits.sort((a, b) => (order.get(a.m.group) ?? 99) - (order.get(b.m.group) ?? 99))
  }, [catalog, only, q, text])

  useEffect(() => {
    if (!open) return
    const off = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', off)
    return () => document.removeEventListener('mousedown', off)
  }, [open])

  const pick = (m: CatalogMeasureMeta) => {
    onChange(m.id)
    setOpen(false)
    setQ('')
  }
  const current = value ? text.measure(value) : ''

  return (
    <div ref={box} className="relative min-w-0">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-muted" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={ariaLabel ?? text.t('metric')}
          value={open ? q : current}
          placeholder={open ? current || text.t('searchMetrics') : text.t('searchMetrics')}
          onFocus={() => {
            setOpen(true)
            setHi(0)
          }}
          onChange={(e) => {
            setQ(e.target.value)
            setHi(0)
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setOpen(true)
              setHi((h) => Math.min(h + 1, items.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setHi((h) => Math.max(h - 1, 0))
            } else if (e.key === 'Enter' && open && items[hi]) {
              e.preventDefault()
              pick(items[hi].m)
            } else if (e.key === 'Escape' && open) {
              e.stopPropagation()
              setOpen(false)
            }
          }}
          className="w-full h-control rounded-lg border border-border-default bg-surface ps-9 pe-8 text-sm text-foreground placeholder:text-foreground-muted focus:outline-none focus:border-accent-500"
        />
        <ChevronDown className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-muted" />
      </div>
      {open && (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 w-full max-h-72 overflow-y-auto rounded-lg border border-border-default bg-surface-elevated shadow-lg py-1">
          {items.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{text.t('noMetrics')}</li>}
          {items.map((x, i) => {
            const head = i === 0 || items[i - 1].m.group !== x.m.group
            return (
              <li key={x.m.id} role="presentation">
                {head && <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{x.group}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={x.m.id === value}
                  onMouseEnter={() => setHi(i)}
                  onClick={() => pick(x.m)}
                  className={`w-full text-start px-3 py-1.5 text-sm flex items-center justify-between gap-2 ${i === hi ? 'bg-surface-secondary' : ''} ${x.m.id === value ? 'text-accent-500 font-medium' : 'text-foreground'}`}
                >
                  <span className="min-w-0 truncate">{x.name}</span>
                  {x.m.snapshot && <span className="shrink-0 text-[11px] text-foreground-muted">{text.t('now')}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

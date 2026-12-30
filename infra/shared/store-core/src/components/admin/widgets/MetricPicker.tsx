'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import Popover from '@/components/ui/Popover'
import type { CatalogMeasureMeta, CatalogMeta } from '@/lib/dashboards/types'
import type { LiveValues } from './adjust/live-values'
import { useWidgetText } from './stores'

// Search field with its list attached underneath: every value the admin may use, by group, with what it comes to now.

interface Entry {
  m: CatalogMeasureMeta
  name: string
  group: string
}

const ROW = 34

/** Values by name, group and id; the groups in the order given. */
export function useMetrics(catalog: CatalogMeta, groups: string[] = catalog.groups): Entry[] {
  const text = useWidgetText()
  return useMemo(() => {
    const order = new Map(groups.map((g, i) => [g, i]))
    return catalog.measures.map((m) => ({ m, name: text.measure(m.id), group: text.group(m.group) })).sort((a, b) => (order.get(a.m.group) ?? 99) - (order.get(b.m.group) ?? 99))
    // text is made anew on every render; the names follow the page's language
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, groups.join()])
}

export const findMetrics = (list: Entry[], q: string) => {
  const needle = q.trim().toLowerCase()
  return needle ? list.filter((x) => `${x.name} ${x.group} ${x.m.id}`.toLowerCase().includes(needle)) : list
}

export function MetricPicker({
  catalog,
  value,
  onChange,
  groups,
  similar = [],
  live,
  ariaLabel,
}: {
  catalog: CatalogMeta
  value: string | undefined
  onChange: (id: string) => void
  /** The groups in the order to show them. */
  groups?: string[]
  /** Offered first, as "Similar to this card". */
  similar?: string[]
  live?: LiveValues
  ariaLabel?: string
}) {
  const text = useWidgetText()
  const listId = useId()
  const box = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLElement>(null)
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const all = useMetrics(catalog, groups)

  const items = useMemo(() => {
    const hits = findMetrics(all, q)
    if (q.trim() || !similar.length) return hits
    const near = similar.flatMap((id) => all.filter((x) => x.m.id === id)).map((x) => ({ ...x, m: { ...x.m, group: '' }, group: text.t('adjust.similar') }))
    return [...near, ...hits]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, q, similar.join()])

  const want = (from: number) => live?.want(items.slice(from, from + 12).map((x) => x.m.id))
  useEffect(() => {
    if (open) want(0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, items, live?.want])
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${hi}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, hi])

  const close = () => {
    setOpen(false)
    setQ('')
  }
  const pick = (id: string) => {
    onChange(id)
    close()
  }
  const current = value ? text.measure(value) : ''

  return (
    <div ref={box} className="relative min-w-0">
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${hi}` : undefined}
        aria-label={ariaLabel ?? text.t('metric')}
        value={open ? q : current}
        placeholder={open ? current || text.t('searchMetrics') : text.t('searchMetrics')}
        onFocus={() => {
          setOpen(true)
          setHi(0)
        }}
        onClick={() => setOpen(true)}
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
            pick(items[hi].m.id)
          } else if (e.key === 'Escape' && open) {
            e.stopPropagation()
            close()
          } else if (e.key === 'Tab') close()
        }}
        className="field-md w-full border border-border-default bg-surface !pe-8 !ps-9 text-foreground placeholder:text-foreground-muted focus:border-accent-500 focus:outline-none"
      />
      <ChevronDown className="pointer-events-none absolute end-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" />
      <Popover
        as="ul"
        ref={list}
        open={open}
        anchor={box}
        placement="bottom-start"
        sameWidth
        fit
        onDismiss={close}
        id={listId}
        role="listbox"
        // The field keeps the focus: a press on the list must not take it away.
        onMouseDown={(e) => e.preventDefault()}
        onScroll={(e) => want(Math.floor(e.currentTarget.scrollTop / ROW))}
        className="rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg"
      >
        {items.length === 0 && <li className="px-3 py-2 text-xs text-foreground-muted">{text.t('noMetrics')}</li>}
        {items.map((x, i) => {
          const now = live?.of(x.m.id)
          return (
            <li key={`${x.m.group}:${x.m.id}`} role="presentation">
              {(i === 0 || items[i - 1].m.group !== x.m.group) && <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{x.group}</p>}
              <button
                type="button"
                id={`${listId}-${i}`}
                data-i={i}
                tabIndex={-1}
                role="option"
                aria-selected={x.m.id === value}
                onMouseEnter={() => setHi(i)}
                onClick={() => pick(x.m.id)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 max-md:min-h-control text-start text-sm ${i === hi ? 'bg-surface-secondary' : ''} ${x.m.id === value ? 'font-medium text-accent-500' : 'text-foreground'}`}
              >
                <span className="min-w-0 truncate">{x.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-foreground-muted">{now ?? (x.m.snapshot ? text.t('now') : '')}</span>
              </button>
            </li>
          )
        })}
      </Popover>
    </div>
  )
}

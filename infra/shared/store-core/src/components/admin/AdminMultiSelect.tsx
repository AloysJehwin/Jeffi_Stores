'use client'

import { useMemo, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check, ChevronDown, Search } from 'lucide-react'
import Popover from '@/components/ui/Popover'
import { MAX_FILTER_VALUES } from '@jeffi/list-filters/client'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import type { SelectOption } from './AdminSelect'

// The kit's drop-down for several values: ticks, a search over long lists, All and Clear. A filter bar hands the choice
// over when the list closes (one navigation), a panel with its own Apply on every tick.

export interface AdminMultiSelectProps {
  values: string[]
  options: SelectOption[]
  onChange: (values: string[]) => void
  /** Field name before the choice: "Status: Confirmed +1". */
  label?: string
  /** Shown while nothing is ticked, which means every value. */
  emptyLabel?: string
  commit?: 'close' | 'live'
  /** The list gets a search field from this many options. */
  searchFrom?: number
  sm?: boolean
  className?: string
  ariaLabel?: string
  disabled?: boolean
  /** Ticks it takes; one more is refused with a sentence. */
  max?: number
}

/** The ticked values in the options' order, all of them: the options need not cover every row, so every one ticked is
 *  still a filter. Unknown values (an old link) stay. */
export function normalizeTicks(ticked: string[], options: SelectOption[]): string[] {
  const set = new Set(ticked)
  const known = options.filter(o => set.has(o.value)).map(o => o.value)
  const rest = ticked.filter(v => !options.some(o => o.value === v))
  return [...known, ...rest]
}

export default function AdminMultiSelect({
  values,
  options,
  onChange,
  label,
  emptyLabel,
  commit = 'close',
  searchFrom = 8,
  sm = false,
  className = '',
  ariaLabel,
  disabled,
  max = MAX_FILTER_VALUES,
}: AdminMultiSelectProps) {
  const t = useTranslations('admin.kit')
  const f = useStoreFormatters()
  const [full, setFull] = useState(false)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>(values)
  const [needle, setNeedle] = useState('')
  const [hi, setHi] = useState(-1)
  const btnRef = useRef<HTMLButtonElement>(null)
  const ticked = open ? draft : values

  const shown = useMemo(() => {
    const n = needle.trim().toLowerCase()
    return n ? options.filter(o => o.label.toLowerCase().includes(n)) : options
  }, [options, needle])

  const summary = (() => {
    const picked = normalizeTicks(ticked, options)
    if (!picked.length) return emptyLabel ?? t('listTools.multi.all')
    const first = options.find(o => o.value === picked[0])?.label ?? picked[0]
    return picked.length === 1 ? first : t('listTools.multi.more', { label: first, count: picked.length - 1 })
  })()
  const text = label ? `${label}: ${summary}` : summary

  const set = (next: string[]) => {
    // Unticking always works, also from an old link with more.
    if (next.length > max && next.length > draft.length) return setFull(true)
    setFull(false)
    setDraft(next)
    if (commit === 'live') onChange(normalizeTicks(next, options))
  }
  const toggle = (v: string) => set(draft.includes(v) ? draft.filter(x => x !== v) : [...draft, v])

  const openList = () => {
    if (disabled) return
    setDraft(values)
    setNeedle('')
    setHi(-1)
    setFull(false)
    setOpen(true)
  }
  const close = (focus = false) => {
    if (!open) return
    setOpen(false)
    if (commit === 'close') {
      const next = normalizeTicks(draft, options)
      const before = normalizeTicks(values, options)
      if (next.join('|') !== before.join('|')) onChange(next)
    }
    if (focus) btnRef.current?.focus()
  }

  function onListKey(e: React.KeyboardEvent) {
    const inSearch = (e.target as HTMLElement).tagName === 'INPUT'
    if (e.key === 'Escape') {
      e.stopPropagation()
      e.preventDefault()
      close(true)
    } else if (e.key === 'Tab') close()
    else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHi(i => Math.min(i + 1, shown.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHi(i => Math.max(i - 1, 0))
    } else if ((e.key === 'Enter' || (e.key === ' ' && !inSearch)) && hi >= 0 && shown[hi]) {
      e.preventDefault()
      toggle(shown[hi].value)
    }
  }

  const size = sm ? 'field-sm' : 'field-md'
  return (
    <div className={className}>
      <button
        ref={btnRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel ?? (label ? text : undefined)}
        disabled={disabled}
        title={text}
        onClick={() => (open ? close() : openList())}
        onKeyDown={e => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            openList()
          }
        }}
        className={`${size} flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border bg-surface text-start transition-all focus:outline-none focus-visible:border-accent-500 focus-visible:ring-2 focus-visible:ring-accent-500/40
          ${open ? 'border-accent-500 ring-2 ring-accent-500' : 'border-border-secondary hover:border-border-default'}
          ${disabled ? 'cursor-not-allowed bg-surface-secondary opacity-50' : ''}`}
      >
        <span className={`min-w-0 truncate ${normalizeTicks(ticked, options).length ? 'text-foreground' : 'text-foreground-muted'}`}>{text}</span>
        <ChevronDown aria-hidden className={`h-3.5 w-3.5 shrink-0 text-foreground-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>
      <Popover
        open={open}
        anchor={btnRef}
        placement="bottom-start"
        sameWidth
        fit
        onDismiss={() => close()}
        onKeyDown={onListKey}
        data-multiselect-dropdown=""
        className="min-w-[14rem] overflow-hidden rounded-lg border border-border-default bg-surface-elevated shadow-xl"
      >
        {options.length >= searchFrom && (
          <div className="relative border-b border-border-default p-1.5">
            <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground-muted" />
            <input
              autoFocus
              value={needle}
              onChange={e => {
                setNeedle(e.target.value)
                setHi(0)
              }}
              placeholder={t('listTools.multi.search')}
              aria-label={t('listTools.multi.search')}
              className="field-sm w-full rounded-md border border-border-secondary bg-surface ps-7 text-foreground placeholder:text-foreground-muted focus:outline-none focus:ring-2 focus:ring-accent-500/40"
            />
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-b border-border-default px-3 py-1 text-xs">
          <button type="button" onClick={() => set([...new Set([...draft, ...shown.map(o => o.value)])])} className="relative hit-44 font-medium text-accent-600 hover:text-accent-700 dark:text-accent-400">
            {t('listTools.multi.all')}
          </button>
          <button type="button" onClick={() => set(needle.trim() ? draft.filter(v => !shown.some(o => o.value === v)) : [])} className="relative hit-44 text-foreground-muted hover:text-foreground">
            {t('listTools.multi.clear')}
          </button>
        </div>
        {full && (
          <p role="alert" className="border-b border-border-default px-3 py-1.5 text-xs text-amber-700 dark:text-amber-400">
            {t('listTools.multi.limit', { max: f.number(max) })}
          </p>
        )}
        <div role="listbox" aria-multiselectable="true" aria-label={label ?? ariaLabel} className="max-h-[280px] overflow-y-auto py-1">
          {!shown.length && <p className="px-3 py-2 text-sm text-foreground-muted">{t('listTools.multi.none')}</p>}
          {shown.map((o, i) => {
            const on = draft.includes(o.value)
            return (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={on}
                data-highlighted={hi === i || undefined}
                disabled={o.disabled}
                onClick={() => toggle(o.value)}
                onMouseEnter={() => setHi(i)}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-start text-sm transition-colors max-md:min-h-control disabled:opacity-50
                  ${hi === i ? 'bg-accent-50 dark:bg-accent-900/20' : ''} ${on ? 'font-medium text-accent-600 dark:text-accent-400' : 'text-foreground-secondary'}`}
              >
                <span aria-hidden className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-accent-500 bg-accent-500' : 'border-border-secondary'}`}>
                  {on && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}</span>
              </button>
            )
          })}
        </div>
      </Popover>
    </div>
  )
}

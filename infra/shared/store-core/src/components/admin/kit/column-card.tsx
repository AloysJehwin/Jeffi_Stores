'use client'

import { Fragment, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown } from 'lucide-react'
import type { DataCol } from './data-table'

/** The columns a phone card starts with whatever the person chose: what the row is, its state, its amount. */
export interface CardHead {
  title: string
  status?: string
  amount?: string
}

/** Chosen columns a card shows before "more". */
export const CARD_LINES = 4

const titled = <T,>(c: DataCol<T>) => typeof c.label === 'string' && !!c.label.trim()

/**
 * A row as a phone card once the person chose the list's columns: the head first (also when its columns are hidden),
 * then the chosen columns in their order, four of them and "+n more". Its one button sits above a card's tap layer.
 */
export function ColumnCard<T>({ r, cols, all, head }: { r: T; cols: DataCol<T>[]; all: DataCol<T>[]; head?: CardHead }) {
  const t = useTranslations('admin.kit')
  const [open, setOpen] = useState(false)
  const pick = (key?: string) => (key ? (cols.find(c => c.key === key) ?? all.find(c => c.key === key)) : undefined)
  const title = pick(head?.title) ?? cols.find(titled) ?? cols[0]
  const status = pick(head?.status)
  const amount = pick(head?.amount)
  const top = new Set([title, status, amount].flatMap(c => (c ? [c.key] : [])))
  const body = cols.filter(c => !top.has(c.key) && titled(c))
  const more = body.length - CARD_LINES
  const shown = open || more <= 0 ? body : body.slice(0, CARD_LINES)
  return (
    <div className="min-w-0 text-start" data-own-card="">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{title?.render(r)}</div>
        {status && <div className="flex shrink-0">{status.render(r)}</div>}
      </div>
      {amount && <div className="mt-1 text-sm font-semibold tabular-nums text-foreground">{amount.render(r)}</div>}
      {shown.length > 0 && (
        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
          {shown.map(c => (
            <div key={c.key} className="min-w-0" data-own-field={c.key}>
              <div className="text-[11px] text-foreground-muted [overflow-wrap:anywhere]">{c.label}</div>
              <div className="text-sm text-foreground [overflow-wrap:anywhere]">{c.render(r)}</div>
            </div>
          ))}
        </div>
      )}
      {more > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={e => {
            e.preventDefault()
            e.stopPropagation()
            setOpen(o => !o)
          }}
          className="relative z-10 mt-1 inline-flex min-h-control items-center gap-1 text-xs font-medium text-accent-600 hover:text-accent-700 dark:text-accent-400"
        >
          {open ? t('phoneLists.fewer') : t('phoneLists.moreLines', { count: more })}
          <ChevronDown aria-hidden className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
    </div>
  )
}

/** The table's own phone card built from the columns the person chose. */
export function ChosenCard<T>({ r, cols, all, head, onClick, footer }: { r: T; cols: DataCol<T>[]; all: DataCol<T>[]; head?: CardHead; onClick?: () => void; footer?: ReactNode }) {
  const untitled = cols.filter(c => typeof c.label !== 'string' || !c.label.trim())
  return (
    <div onClick={onClick} data-list-card="" className={`rounded-xl border border-border-default bg-surface-elevated p-3 text-sm max-md:p-4 ${onClick ? 'cursor-pointer' : ''}`}>
      <ColumnCard r={r} cols={cols} all={all} head={head} />
      {(untitled.length > 0 || footer) && (
        <div className="mt-2 flex flex-wrap items-center justify-end gap-2 empty:hidden" onClick={e => e.stopPropagation()}>
          {untitled.map(c => (
            <Fragment key={c.key}>{c.render(r)}</Fragment>
          ))}
          {footer}
        </div>
      )}
    </div>
  )
}

/** A table's own phone card while its rows can be ticked: the box beside it. */
export function TickCard({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }) {
  const t = useTranslations('admin.kit')
  return (
    <div className="flex items-start gap-1">
      <label className="flex h-control w-8 shrink-0 cursor-pointer items-center justify-center">
        <input type="checkbox" aria-label={t('table.selectRow')} checked={on} onChange={onToggle} />
      </label>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}

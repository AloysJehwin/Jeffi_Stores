'use client'

import { Fragment, type ReactNode } from 'react'

export interface CardCol<T> {
  key: string
  label: ReactNode
  render: (r: T) => ReactNode
}

/** On phones a table in a card that runs to its edges (Card `flush`) keeps the title's inset. */
export const flushInset = 'max-md:[[data-flush]_&]:px-4'

/** The search and filters above such a table keep the title's inset on every screen. */
export const flushToolbarInset = `${flushInset} md:[[data-flush]_&]:px-5`

/** One table row as a phone card: the title column on top, the rest as labelled pairs, untitled cells (actions) last. */
export function StackedCard<T>({
  r,
  cols,
  titleKey,
  footer,
  onClick,
}: {
  r: T
  cols: CardCol<T>[]
  /** Column used as the card's heading; defaults to the first. */
  titleKey?: string
  footer?: ReactNode
  onClick?: () => void
}) {
  const title = cols.find(c => c.key === titleKey) ?? cols[0]
  const rest = cols.filter(c => c !== title)
  const fields = rest.filter(c => c.label)
  const untitled = rest.filter(c => !c.label)
  return (
    <div onClick={onClick} data-list-card="" className={`rounded-xl border border-border-default bg-surface-elevated p-3 text-sm max-md:p-4 ${onClick ? 'cursor-pointer' : ''}`}>
      {title && <div className="min-w-0 font-medium text-foreground [overflow-wrap:anywhere]">{title.render(r)}</div>}
      {fields.length > 0 && (
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
          {fields.map(c => (
            <div key={c.key} className="min-w-0">
              <dt className="text-[11px] text-foreground-muted">{c.label}</dt>
              <dd className="tabular-nums text-foreground [overflow-wrap:anywhere]">{c.render(r)}</dd>
            </div>
          ))}
        </dl>
      )}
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

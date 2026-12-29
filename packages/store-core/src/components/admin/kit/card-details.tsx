'use client'

import { Fragment, useMemo, type ReactNode } from 'react'
import type { DataCol } from './data-table'
import { useAskValues, useListColumnsState, useOwnColumns } from './own-columns'

// A card list's details under the list's column menu, no table needed: the menu shows, hides and orders them and
// adds the list's extra columns, whose values are read for the cards on screen.

/** One detail of a card; `render` gives null where a card has nothing for it. */
export interface CardDetail<T> {
  key: string
  label: string
  render: (r: T) => ReactNode
  /** An extra column the person added: its value as text. */
  extra?: boolean
  /** An added column that holds a number: a table sets it to the end. */
  num?: boolean
}

/** The details as the person chose them for the list (its registry key); the given ones, in their order, until then. */
export function useCardDetails<T>({ list, details, rows, id }: { list: string; details: CardDetail<T>[]; rows: T[]; id: (r: T) => string }): CardDetail<T>[] {
  const cols = useMemo(() => details.map((d): DataCol<T> => ({ key: d.key, label: d.label, render: d.render })), [details])
  const own = useOwnColumns({ list }, cols, id, false)
  useAskValues(own.need, rows)
  return useMemo(() => own.cols.map(c => ({ key: c.key, label: String(c.label), render: c.render, extra: c.key.startsWith('+'), ...(c.num ? { num: true } : {}) })), [own.cols])
}

/** Once the person chose the list's columns: the chosen details a card does not show by itself, in the chosen order. */
export function useLackingDetails<T>(list: string, chosen: CardDetail<T>[], onCard: ReadonlySet<string>): CardDetail<T>[] {
  const picked = !!useListColumnsState()?.choices[list]?.length
  return useMemo(() => (picked ? chosen.filter(d => !onCard.has(d.key)) : []), [picked, chosen, onCard])
}

/** Details as label and value lines, for a card without a details grid. */
export function DetailLines<T>({ r, details }: { r: T; details: CardDetail<T>[] }) {
  if (!details.length) return null
  return (
    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-start text-xs" data-own-lines="">
      {details.map(d => (
        <Fragment key={d.key}>
          <span className="text-foreground-muted">{d.label}</span>
          <span className="min-w-0 truncate text-foreground">{d.render(r)}</span>
        </Fragment>
      ))}
    </div>
  )
}

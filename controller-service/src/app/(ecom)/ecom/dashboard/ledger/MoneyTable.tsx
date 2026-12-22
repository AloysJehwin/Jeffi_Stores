import type { ReactNode } from 'react'
import { fmt } from '../_components/finance'

export const ROW = 'border-t border-border-default'
/** Credit sage, debit burgundy. */
export const tone = (n: number) => (n >= 0 ? 'org-sage-text' : 'org-burgundy-text')
export const toneFill = (n: number) => (n >= 0 ? 'org-sage org-sage-text' : 'org-rose org-burgundy-text')
export const signed = (n: number) => `${n >= 0 ? '+' : '−'}${fmt(n)}`

/** A money table whose headings stay put while its rows scroll, with the totals row pinned under them. Given `cards`
 *  (one <li> a row) and `cardsTotal`, phones get those instead of a table that scrolls sideways. */
export default function MoneyTable({ columns, footer, minWidth = 'min-w-[700px]', cards, cardsTotal, children }: {
  columns: { label: string; right?: boolean }[]
  footer?: ReactNode
  minWidth?: string
  cards?: ReactNode
  cardsTotal?: ReactNode
  children: ReactNode
}) {
  return (
    <>
    {cards && (
      <div className="overflow-hidden rounded-[1.5rem] border border-border-default bg-surface-elevated sm:hidden">
        <ul className="divide-y divide-border-default">{cards}</ul>
        {cardsTotal && <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border-default bg-surface-secondary px-4 py-3 text-sm">{cardsTotal}</div>}
      </div>
    )}
    <div className={`max-h-[70vh] overflow-auto rounded-[1.5rem] border border-border-default bg-surface-elevated ${cards ? 'max-sm:hidden' : ''}`}>
      <table className={`w-full text-sm ${minWidth}`}>
        <thead>
          <tr>
            {columns.map(c => (
              <th key={c.label} scope="col" className={`org-sand sticky top-0 z-10 px-4 py-3 text-xs font-semibold uppercase tracking-widest text-foreground-secondary ${c.right ? 'text-right' : 'text-left'}`}>{c.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
        {footer && <tfoot className="[&_td]:sticky [&_td]:bottom-0 [&_td]:bg-surface-secondary">{footer}</tfoot>}
      </table>
    </div>
    </>
  )
}

/** One label and figure in a phone money card. */
export function CardFigure({ label, children, className = '' }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3">
      <dt className="min-w-0 break-words text-xs text-foreground-muted">{label}</dt>
      <dd className={`shrink-0 tabular-nums ${className}`}>{children}</dd>
    </div>
  )
}

import type { ReactNode } from 'react'
import { fmt } from '../_components/finance'

export const ROW = 'border-t border-border-default'
/** Credit sage, debit burgundy. */
export const tone = (n: number) => (n >= 0 ? 'org-sage-text' : 'org-burgundy-text')
export const toneFill = (n: number) => (n >= 0 ? 'org-sage org-sage-text' : 'org-rose org-burgundy-text')
export const signed = (n: number) => `${n >= 0 ? '+' : '−'}${fmt(n)}`

/** A money table whose headings stay put while its rows scroll, with the totals row pinned under them. */
export default function MoneyTable({ columns, footer, minWidth = 'min-w-[700px]', children }: {
  columns: { label: string; right?: boolean }[]
  footer?: ReactNode
  minWidth?: string
  children: ReactNode
}) {
  return (
    <div className="max-h-[70vh] overflow-auto rounded-[1.5rem] border border-border-default bg-surface-elevated">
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
  )
}

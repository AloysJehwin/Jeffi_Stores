import type { ReactNode } from 'react'
import { ownWay } from '@/components/ui/Ltr'

// Server-safe. For a card or a window with many short values; `Fields` (label above value) is for a page's own details.

/** Label/value lines: every label at the start, every value at the end, a hairline between two lines. */
export function Facts({ children }: { children: ReactNode }) {
  return <dl className="min-w-0 divide-y divide-border-default text-sm">{children}</dl>
}

/** One line; an empty value draws nothing. `block` puts a longer text (a note) under its label instead. */
export function Fact({ label, value, block }: { label: ReactNode; value: ReactNode; block?: boolean }) {
  if (value == null || value === '' || value === false) return null
  if (block)
    return (
      <div className="py-2 first:pt-0 last:pb-0">
        <dt className="text-foreground-muted">{label}</dt>
        <dd className="mt-0.5 whitespace-pre-line break-words text-foreground">{ownWay(value)}</dd>
      </div>
    )
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
      <dt className="min-w-0 max-w-[45%] shrink-0 break-words sm:max-w-[55%] text-foreground-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-end tabular-nums text-foreground [overflow-wrap:anywhere]">{ownWay(value)}</dd>
    </div>
  )
}

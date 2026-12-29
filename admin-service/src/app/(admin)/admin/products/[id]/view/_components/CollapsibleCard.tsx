'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

/** The product's groups in one card, one under the other. */
export function GroupList({ children }: { children: ReactNode }) {
  return <div data-card="" className="min-w-0 divide-y divide-border-default overflow-hidden rounded-xl border border-border-default bg-surface-elevated">{children}</div>
}

/** One group of the list: closed unless `defaultOpen`, it opens in place. `onOpen` fires each time it opens (lazy loads).
 * `flush`: the body takes the full width (a table with its own padding). */
export function CollapsibleCard({ title, children, onOpen, defaultOpen = false, flush = false }: { title: string; children: ReactNode; onOpen?: () => void; defaultOpen?: boolean; flush?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="min-w-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open) onOpen?.()
          setOpen(!open)
        }}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-start transition-colors hover:bg-surface-secondary md:px-5 max-md:min-h-control"
      >
        <span className="min-w-0 break-words text-sm font-semibold uppercase tracking-wide text-foreground">{title}</span>
        <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 text-foreground-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {/* Flush on a phone still lines its stacked rows up with the titles (8 px here, 8 px in each cell). */}
      {open && <div className={flush ? 'border-t border-border-default max-md:px-2' : 'px-4 pb-4 md:px-5 md:pb-5'}>{children}</div>}
    </section>
  )
}

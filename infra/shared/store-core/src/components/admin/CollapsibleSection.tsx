'use client'

import { useState, type ReactNode } from 'react'

interface Props {
  title: string
  count?: number
  defaultOpen?: boolean
  children: ReactNode
  className?: string
}

export default function CollapsibleSection({ title, count, defaultOpen = false, children, className }: Props) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div data-anchor="section" className={className ?? 'bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5'}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        data-anchor-toggle
        className="w-full flex items-center justify-between gap-3 group max-md:min-h-control"
      >
        <span className="flex min-w-0 items-center gap-2 text-start">
          <span className="min-w-0 break-words text-sm font-semibold text-foreground uppercase tracking-wide">{title}</span>
          {typeof count === 'number' && count > 0 && (
            <span className="text-xs font-semibold bg-surface-secondary text-foreground-secondary px-1.5 py-0.5 rounded-full tabular-nums">
              {count}
            </span>
          )}
        </span>
        <svg
          className={`w-4 h-4 shrink-0 text-foreground-muted transition-transform group-hover:text-foreground ${open ? 'rotate-180' : ''}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  )
}

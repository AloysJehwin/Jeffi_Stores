'use client'

import { Children, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslations } from 'next-intl'

// The order page's folded parts: cards that start closed, and the tail of a long item list.

export function FoldedCard({ title, hint, children }: { title: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <details className="group min-w-0 overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 sm:px-5 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{title}</h2>
          {hint && <p className="mt-0.5 text-xs text-foreground-muted">{hint}</p>}
        </div>
        <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-foreground-muted transition-transform group-open:rotate-180" />
      </summary>
      {children}
    </details>
  )
}

/** The first `limit` children, with a toggle for the rest. */
export default function FirstItems({ children, limit = 10 }: { children: ReactNode; limit?: number }) {
  const t = useTranslations('admin.commerce')
  const [all, setAll] = useState(false)
  const rows = Children.toArray(children)
  if (rows.length <= limit) return <>{rows}</>
  return (
    <>
      {all ? rows : rows.slice(0, limit)}
      <button
        type="button"
        onClick={() => setAll(v => !v)}
        aria-expanded={all}
        className="control-md w-full justify-center border focus-visible:ring-2 focus-visible:ring-accent-500 border-border-default text-sm font-medium text-accent-500 hover:bg-surface-secondary"
      >
        {all ? t('orders.view.showFewerItems') : t('orders.view.showAllItems', { count: rows.length })}
      </button>
    </>
  )
}

'use client'

import type { ReactNode } from 'react'

interface MobilePickCardProps {
  name: string
  badge: ReactNode
  /** One short line each. */
  children: ReactNode
  onOpen: () => void
}

/** A phone card that opens its row's details; held, the list's TickCard around it picks it. */
export default function MobilePickCard({ name, badge, children, onOpen }: MobilePickCardProps) {
  return (
    <div data-list-card="" className="flex rounded-xl border border-border-default bg-surface-elevated shadow-sm">
      <button type="button" onClick={onOpen} aria-haspopup="dialog" className="min-w-0 flex-1 rounded-xl p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
        <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
          <span className="min-w-0 max-w-full text-sm font-medium text-foreground [overflow-wrap:anywhere]">{name}</span>
          {badge}
        </span>
        <span className="mt-1 block space-y-0.5 text-xs text-foreground-muted [overflow-wrap:anywhere]">{children}</span>
      </button>
    </div>
  )
}

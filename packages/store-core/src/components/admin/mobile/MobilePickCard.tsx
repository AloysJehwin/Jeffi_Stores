'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

interface MobilePickCardProps {
  name: string
  badge: ReactNode
  /** One short line each. */
  children: ReactNode
  picked: boolean
  /** Left out for people who may only read. */
  onPick?: () => void
  onOpen: () => void
}

/** A phone card of a list whose rows can be ticked: the box chooses, the rest of the card opens the details. */
export default function MobilePickCard({ name, badge, children, picked, onPick, onOpen }: MobilePickCardProps) {
  const t = useTranslations('admin.kit')
  return (
    <div data-list-card="" className={`flex rounded-xl border bg-surface-elevated shadow-sm ${picked ? 'border-accent-500' : 'border-border-default'}`}>
      {onPick && (
        <label className="flex w-11 shrink-0 cursor-pointer justify-center pt-4">
          <input type="checkbox" checked={picked} onChange={onPick} aria-label={`${t('table.selectRow')}: ${name}`} className="mt-0.5 h-4 w-4" />
        </label>
      )}
      <button type="button" onClick={onOpen} aria-haspopup="dialog" className={`min-w-0 flex-1 rounded-xl py-4 pe-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${onPick ? '' : 'ps-4'}`}>
        <span className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
          <span className="min-w-0 max-w-full text-sm font-medium text-foreground [overflow-wrap:anywhere]">{name}</span>
          {badge}
        </span>
        <span className="mt-1 block space-y-0.5 text-xs text-foreground-muted [overflow-wrap:anywhere]">{children}</span>
      </button>
    </div>
  )
}

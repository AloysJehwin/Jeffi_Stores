'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

export const pickedCls = 'control-md whitespace-nowrap border border-border-default text-foreground hover:bg-surface-secondary disabled:opacity-50 max-md:px-2'

/** Over a list of products while some are ticked: how many, "all that match the filters", and what can be done with them. */
export default function PickedBar({
  all,
  number,
  total,
  busy,
  onAll,
  onClear,
  children,
  words,
  className = '',
}: {
  all: boolean
  number: number
  total: number
  busy?: boolean
  onAll: () => void
  onClear: () => void
  children: ReactNode
  /** Other words for "all that match" and for all of them ticked; those of the filters by default. */
  words?: { matching: string; all: string }
  className?: string
}) {
  const t = useTranslations('admin.marketing.channelProducts')
  const tk = useTranslations('admin.kit')
  const f = useStoreFormatters()
  return (
    <div className={`sticky top-0 z-10 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-accent-500/50 bg-surface-elevated px-4 py-3 shadow-sm max-md:px-3 ${className}`}>
      <p className="text-sm font-medium text-foreground">{all ? (words?.all ?? t('pick.all', { count: f.number(number) })) : tk('filters.selected', { count: f.number(number) })}</p>
      {!all && total > number && (
        <button type="button" onClick={onAll} disabled={busy} className="text-start text-sm font-medium text-accent-600 hover:underline max-md:min-h-control dark:text-accent-400">
          {words?.matching ?? t('pick.matching', { count: f.number(total) })}
        </button>
      )}
      <div className="ms-auto flex flex-wrap items-center gap-2 max-md:ms-0 max-md:grid max-md:w-full max-md:grid-cols-2">
        {children}
        <button type="button" onClick={onClear} disabled={busy} className="control-md whitespace-nowrap text-foreground-muted hover:text-foreground max-md:px-2">
          {tk('table.clearSelection')}
        </button>
      </div>
    </div>
  )
}

'use client'

import { ArrowDown, Loader2, RotateCcw } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { OlderHistory as History } from './useOlderHistory'

const pill = 'inline-flex items-center gap-1.5 rounded-full border border-border-default bg-surface-elevated px-3 py-1 max-md:relative max-md:hit-44 text-[11px] text-foreground-secondary shadow-sm hover:bg-surface-secondary'

export interface OlderHistoryProps extends Pick<History, 'sentinelRef' | 'loading' | 'failed' | 'load'> {
  hasMore: boolean
  className?: string
}

/**
 * The row above the oldest message: the sentinel that loads the page above on the way up, then its spinner, a retry
 * after a failure, or a button (keyboards, browsers without IntersectionObserver). One fixed height in every state.
 */
export function OlderHistory({ hasMore, loading, failed, load, sentinelRef, className = '' }: OlderHistoryProps) {
  const t = useTranslations('ui.chat.history')
  if (!hasMore && !loading) return null
  return (
    <div className={`relative flex h-8 shrink-0 items-center justify-center ${className}`}>
      <span ref={sentinelRef} aria-hidden className="absolute inset-x-0 top-0 h-px" />
      {loading ? (
        <span role="status" className="inline-flex items-center gap-1.5 text-[11px] text-foreground-muted">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {t('loading')}
        </span>
      ) : failed ? (
        <button type="button" onClick={load} className={pill}>
          <RotateCcw className="h-3 w-3" aria-hidden /> {t('failed')}
        </button>
      ) : (
        <button type="button" onClick={load} className={pill}>
          {t('loadEarlier')}
        </button>
      )}
    </div>
  )
}

export interface JumpToLatestProps {
  show: boolean
  /** New messages that came in below; the label counts them. */
  count?: number
  onClick: () => void
  className?: string
}

/** Back to the newest message, after scrolling up through history. */
export function JumpToLatest({ show, count = 0, onClick, className = 'absolute bottom-3 left-1/2 -translate-x-1/2' }: JumpToLatestProps) {
  const t = useTranslations('ui.chat')
  if (!show) return null
  return (
    <button type="button" onClick={onClick} className={`z-10 inline-flex h-9 max-md:h-control items-center gap-1.5 whitespace-nowrap rounded-full bg-primary-500 px-3.5 text-xs font-semibold text-white shadow-lg hover:bg-primary-600 ${className}`}>
      <ArrowDown className="h-3.5 w-3.5" aria-hidden />
      {count > 0 ? t('list.newMessages', { count }) : t('history.jumpToLatest')}
    </button>
  )
}

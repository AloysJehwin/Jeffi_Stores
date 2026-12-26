'use client'

import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'

// Prev/Next pager for customer account lists (rewards history, coupons, referrals).
export default function Pagination({
  page,
  total,
  pageSize,
  onChange,
  busy,
}: {
  page: number
  total: number
  pageSize: number
  onChange: (page: number) => void
  busy?: boolean
}) {
  const t = useTranslations('storefront.listing.pagination')
  const tc = useTranslations('common')
  const fmt = useStoreFormatters()
  const pages = Math.max(1, Math.ceil(total / pageSize))
  if (pages <= 1) return null
  const from = (page - 1) * pageSize + 1
  const to = Math.min(total, page * pageSize)
  return (
    <nav aria-label={t('label')} className="mt-4 flex items-center justify-between gap-3 border-t border-border-default pt-3">
      <p className="text-xs text-foreground-muted">
        {t('range', { from: fmt.number(from), to: fmt.number(to), total: fmt.number(total) })}
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange(page - 1)}
          disabled={page <= 1 || busy}
          className="ui-btn inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 rounded-lg border border-border-default text-sm text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {t('prev')}
        </button>
        <span className="text-xs text-foreground-muted tabular-nums" aria-live="polite">
          {page} / {pages}
        </span>
        <button
          type="button"
          onClick={() => onChange(page + 1)}
          disabled={page >= pages || busy}
          className="ui-btn inline-flex items-center min-h-control md:min-h-0 px-3 py-1.5 rounded-lg border border-border-default text-sm text-foreground-secondary hover:bg-surface-secondary disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {tc('actions.next')}
        </button>
      </div>
    </nav>
  )
}

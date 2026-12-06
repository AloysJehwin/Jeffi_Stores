import Link from 'next/link'
import { useTranslations } from 'next-intl'

interface PaginationProps {
  page: number
  totalPages: number
  buildHref: (page: number) => string
}

export default function Pagination({ page, totalPages, buildHref }: PaginationProps) {
  const t = useTranslations('ui.controls')
  const tc = useTranslations('common')
  if (totalPages <= 1) return null

  const btnCls =
    'control-xs font-medium border border-border-default text-foreground-secondary hover:bg-surface-secondary transition-colors'

  return (
    <div className="flex items-center justify-between mt-8 mb-4 gap-2">
      <Link
        href={buildHref(page - 1)}
        scroll={false}
        className={`${btnCls} ${page <= 1 ? 'opacity-40 pointer-events-none' : ''}`}
        aria-disabled={page <= 1}
      >
        {t('previousPage')}
      </Link>
      <span className="text-xs text-foreground-muted whitespace-nowrap">
        {page}/{totalPages}
      </span>
      <Link
        href={buildHref(page + 1)}
        scroll={false}
        className={`${btnCls} ${page >= totalPages ? 'opacity-40 pointer-events-none' : ''}`}
        aria-disabled={page >= totalPages}
      >
        {tc('actions.next')}
      </Link>
    </div>
  )
}

'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { CompactStat, numStr, rsCompact } from '@/components/admin/dashboard/Primitives'
import type { Intent, SearchTerm } from '@/lib/shared/crm-insights-shared'

export default function IntentCard({ intent, topSearches }: { intent: Intent; topSearches: SearchTerm[] }) {
  const t = useTranslations('admin.customers')
  const totalAbandoned = intent.abandoned.reduce((s, a) => s + a.count, 0)
  const empty =
    totalAbandoned === 0 && intent.savedForLater === 0 && intent.wishlistItems === 0 && topSearches.length === 0
  if (empty) return null

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('crm.intent.title')}</h2>

      <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">{t('crm.intent.abandonedCarts')}</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        {intent.abandoned.map(a => (
          <CompactStat key={a.label} label={a.label} value={numStr(a.count)} sub={rsCompact(a.value)} />
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-4 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <CompactStat label={t('crm.intent.savedForLater')} value={numStr(intent.savedForLater)} />
        <CompactStat label={t('crm.intent.wishlistItems')} value={numStr(intent.wishlistItems)} />
        <CompactStat label={t('crm.intent.wishlistInStock')} value={numStr(intent.wishlistInStock)} />
      </div>

      {topSearches.length > 0 && (
        <>
          <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">{t('crm.intent.topSearches')}</p>
          <div className="flex flex-wrap gap-2">
            {topSearches.map(term => (
              <Link
                key={term.query}
                href={ap(`/admin/products?search=${encodeURIComponent(term.query)}`)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-surface-secondary text-foreground-secondary rounded-full text-xs font-medium hover:bg-surface-secondary/50 transition-colors"
              >
                {term.query}
                <span className="text-[10px] opacity-70 tabular-nums">{term.count}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

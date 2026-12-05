'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ap } from '@/lib/shared/admin-path'
import { CompactStat, numStr, hoursStr, Chip } from '@/components/admin/dashboard/Primitives'
import type { Service, LowReview } from '@/lib/shared/crm-insights-shared'

type T = ReturnType<typeof useTranslations<'admin.customers'>>

function agoStr(iso: string | null, t: T): string {
  if (!iso) return ''
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  if (!Number.isFinite(d) || d < 0) return ''
  return d === 0 ? t('crm.service.today') : t('crm.service.daysAgo', { count: d, n: String(d) })
}

export default function ServiceCard({ service, lowReviews }: { service: Service; lowReviews: LowReview[] }) {
  const t = useTranslations('admin.customers')
  const empty =
    service.opened === 0 &&
    service.closed === 0 &&
    service.reviews === 0 &&
    service.unansweredChats === 0 &&
    service.unansweredInbound === 0 &&
    lowReviews.length === 0
  if (empty) return null

  return (
    <div className="bg-surface-elevated rounded-xl border border-border-default p-4 sm:p-5">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground mb-4">{t('crm.service.title')}</h2>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
        <CompactStat label={t('crm.service.chatsOpened')} value={numStr(service.opened)} />
        <CompactStat label={t('crm.service.chatsClosed')} value={numStr(service.closed)} />
        <CompactStat
          label={t('crm.service.firstReply')}
          value={hoursStr(service.medianFirstResponseMin == null ? null : service.medianFirstResponseMin / 60)}
        />
        <CompactStat
          label={t('crm.service.resolution')}
          value={hoursStr(service.medianResolutionMin == null ? null : service.medianResolutionMin / 60)}
        />
        <CompactStat
          label={t('crm.service.unansweredChats')}
          value={numStr(service.unansweredChats)}
          tone={service.unansweredChats > 0 ? 'text-amber-600 dark:text-amber-400' : undefined}
        />
        <CompactStat
          label={t('crm.service.unansweredInbound')}
          value={numStr(service.unansweredInbound)}
          tone={service.unansweredInbound > 0 ? 'text-amber-600 dark:text-amber-400' : undefined}
        />
        <CompactStat
          label={t('crm.service.reviews')}
          value={numStr(service.reviews)}
          sub={service.avgRating == null ? undefined : t('crm.service.avg', { rating: service.avgRating.toFixed(1) })}
        />
        <CompactStat label={t('crm.service.paidOrders')} value={numStr(service.paidOrders)} />
      </div>

      {lowReviews.length > 0 && (
        <>
          <p className="text-[11px] uppercase tracking-wide text-foreground-muted font-medium mb-2">
            {t('crm.service.lowReviews')}
          </p>
          <div className="divide-y divide-border-default">
            {lowReviews.map(lr => (
              <Link
                key={lr.id}
                href={ap(lr.userId ? `/admin/customers/${lr.userId}/view` : '/admin/reviews?filter=all')}
                className="flex items-center gap-3 py-2 group hover:bg-surface-secondary/50 -mx-2 px-2 rounded-lg transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-foreground truncate group-hover:text-accent-600 transition-colors" title={lr.productName || t('crm.service.aProduct')}>
                    {lr.productName || t('crm.service.aProduct')}
                  </p>
                  <p className="text-[11px] text-foreground-muted truncate mt-0.5" title={`${lr.name}, ${agoStr(lr.createdAt, t)}`}>
                    {lr.name}, {agoStr(lr.createdAt, t)}
                  </p>
                </div>
                <Chip tone="bad">{t('crm.service.stars', { rating: lr.rating })}</Chip>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

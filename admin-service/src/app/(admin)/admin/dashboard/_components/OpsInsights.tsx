'use client'

import { useTranslations } from 'next-intl'
import { useHasScope } from '@/contexts/AdminScopesContext'
import { ap } from '@/lib/shared/admin-path'
import type { DashboardAnalytics } from '@/lib/queries'
import { Section, CompactStat, MiniStat, pctStr, hoursStr, daysStr, delta } from '@/components/admin/kit'
import { SectionLink } from './SectionLink'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useDashMoney } from './dash-money'

export default function OpsInsights({ data, host }: { data: DashboardAnalytics; host: string }) {
  const t = useTranslations('admin.core')
  const ta = useTranslations('admin.analytics')
  const { rs, numStr } = useDashMoney()
  // Delhivery ships for stores in India; abroad the amount reads in the store's own currency.
  const india = useStoreIsIndia()
  const { fulfilment: f, attention: a, engagement: e, cash } = data.insights
  const canReturns = useHasScope('returns:read')
  const canReviews = useHasScope('reviews:read')
  const canTasks = useHasScope('tasks:read')
  const canCrm = useHasScope('crm:read')

  return (
    // Tablets: two per row, service under them at full width; three across only from xl, so the stat labels keep their width.
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:[&>*:last-child]:col-span-2 xl:grid-cols-3 xl:[&>*:last-child]:col-span-1">
      <Section title={t('dashboard.ops.speed')} action={<SectionLink href={ap('/admin/orders?status=processing', host)} label={t('dashboard.links.processing')} />}>
        <div className="grid grid-cols-2 gap-2">
          <CompactStat
            label={t('dashboard.ops.timeToShip')}
            value={hoursStr(f.avgHoursToShip)}
            sub={t('dashboard.ops.prev', { value: hoursStr(f.avgHoursToShipPrev) })}
            pct={delta(f.avgHoursToShip, f.avgHoursToShipPrev)}
            invert
          />
          <CompactStat label={t('dashboard.ops.deliveryTime')} value={daysStr(f.avgDaysToDeliver)} sub={t('dashboard.ops.shipToDoorstep')} />
          <CompactStat
            label={t('dashboard.ops.onTime')}
            value={pctStr(f.onTimePct, 0)}
            sub={f.etaSample ? t('dashboard.ops.withEta', { count: numStr(f.etaSample) }) : t('dashboard.ops.noEta')}
          />
          {india && (
            <CompactStat
              label={t('dashboard.ops.viaDelhivery')}
              value={numStr(cash.shippedViaDelhivery)}
              sub={t('dashboard.ops.awbs')}
              href={ap('/admin/delhivery', host)}
            />
          )}
        </div>
        <div className="mt-3 pt-3 border-t border-border-default space-y-0.5">
          <MiniStat
            label={t('dashboard.ops.pending24')}
            value={numStr(a.pendingOver24h)}
            tone={a.pendingOver24h ? 'text-amber-600 dark:text-amber-400' : undefined}
            href={ap('/admin/orders?status=pending', host)}
          />
          <MiniStat
            label={t('dashboard.ops.unshipped48')}
            value={numStr(a.unshippedOver48h)}
            tone={a.unshippedOver48h ? 'text-red-500' : undefined}
            href={ap('/admin/orders?status=processing', host)}
          />
          <MiniStat
            label={t('dashboard.ops.deliveryAttempted')}
            value={numStr(a.deliveryAttempted)}
            tone={a.deliveryAttempted ? 'text-amber-600 dark:text-amber-400' : undefined}
            href={ap('/admin/orders?status=out_for_delivery', host)}
          />
        </div>
      </Section>

      <Section title={t('dashboard.ops.quality')} action={<SectionLink href={canReturns ? ap('/admin/returns', host) : undefined} label={canReturns ? t('dashboard.links.returns') : undefined} />}>
        <div className="grid grid-cols-2 gap-2">
          <CompactStat
            label={t('dashboard.ops.cancelRate')}
            value={pctStr(f.cancelRate)}
            sub={t('dashboard.ops.prev', { value: pctStr(f.cancelRatePrev) })}
            pct={delta(f.cancelRate, f.cancelRatePrev)}
            invert
            href={ap('/admin/orders?status=cancelled', host)}
          />
          <CompactStat
            label={t('dashboard.ops.returnRate')}
            value={pctStr(f.returnRate)}
            sub={t('dashboard.ops.requestsInRange', { count: numStr(f.returnsInRange) })}
            href={canReturns ? ap('/admin/returns', host) : undefined}
          />
          <CompactStat label={t('dashboard.ops.guestCheckouts')} value={pctStr(f.guestShare, 0)} sub={t('dashboard.ops.ofOrders')} />
          <CompactStat
            label={t('dashboard.ops.cancelRequests')}
            value={numStr(a.cancelRequested)}
            sub={t('dashboard.ops.awaitingDecision')}
            tone={a.cancelRequested ? 'text-amber-600 dark:text-amber-400' : undefined}
            href={ap('/admin/orders?status=cancel_requested', host)}
          />
        </div>
        <div className="mt-3 pt-3 border-t border-border-default space-y-0.5">
          {canReturns && (
            <MiniStat
              label={t('dashboard.ops.openReturns')}
              value={numStr(a.openReturns)}
              tone={a.openReturns ? 'text-amber-600 dark:text-amber-400' : undefined}
              href={ap('/admin/returns', host)}
            />
          )}
          {india && (
            <MiniStat
              label={t('dashboard.ops.rtoInTransit')}
              value={numStr(data.returns.rtoInTransit)}
              tone={data.returns.rtoInTransit ? 'text-amber-600 dark:text-amber-400' : undefined}
              href={canReturns ? ap('/admin/returns', host) : undefined}
            />
          )}
          <MiniStat
            label={t('dashboard.ops.unpaidOnline')}
            value={numStr(a.unpaidOnline)}
            sub={
              a.unpaidOnline
                ? india
                  ? t('dashboard.ops.awaitingPayment', { amount: Math.round(a.unpaidOnlineAmount).toLocaleString('en-IN') })
                  : ta('abroad.awaitingPayment', { amount: rs(a.unpaidOnlineAmount) })
                : undefined
            }
            tone={a.unpaidOnline ? 'text-red-500' : undefined}
            href={ap('/admin/orders', host)}
          />
        </div>
      </Section>

      <Section title={t('dashboard.ops.service')} action={<SectionLink href={canReviews ? ap('/admin/reviews', host) : undefined} label={canReviews ? t('dashboard.links.reviews') : undefined} />}>
        <div className="space-y-0.5">
          <MiniStat
            label={t('dashboard.ops.openChats')}
            value={numStr(a.supportOpen)}
            tone={a.supportOpen ? 'text-amber-600 dark:text-amber-400' : undefined}
            href={canCrm ? ap('/admin/crm', host) : undefined}
          />
          <MiniStat
            label={t('dashboard.ops.chatsInRange')}
            value={numStr(e.supportInRange)}
            sub={e.supportResolutionHours != null ? t('dashboard.ops.avgToClose', { duration: hoursStr(e.supportResolutionHours) }) : undefined}
          />
          <MiniStat
            label={t('dashboard.ops.newReviews')}
            value={numStr(e.newReviews)}
            sub={e.avgRating != null ? t('dashboard.ops.avgRating', { rating: e.avgRating }) : undefined}
            href={canReviews ? ap('/admin/reviews', host) : undefined}
          />
          <MiniStat
            label={t('dashboard.ops.storeRating')}
            value={e.avgRatingAll != null ? `${e.avgRatingAll} / 5` : t('dashboard.ops.na')}
            sub={t('dashboard.ops.allReviews')}
          />
          <MiniStat
            label={t('dashboard.ops.lowRatings')}
            value={numStr(e.lowRatingReviews)}
            tone={e.lowRatingReviews ? 'text-red-500' : undefined}
            href={canReviews ? ap('/admin/reviews', host) : undefined}
          />
          {canReviews && (
            <MiniStat
              label={t('dashboard.ops.awaitingApproval')}
              value={numStr(a.pendingReviews)}
              tone={a.pendingReviews ? 'text-amber-600 dark:text-amber-400' : undefined}
              href={ap('/admin/reviews', host)}
            />
          )}
          {canTasks && (
            <MiniStat
              label={t('dashboard.ops.openTasks')}
              value={numStr(a.openTasks)}
              sub={a.overdueTasks ? t('dashboard.ops.overdue', { count: numStr(a.overdueTasks) }) : undefined}
              tone={a.overdueTasks ? 'text-red-500' : undefined}
              href={ap('/admin/tasks', host)}
            />
          )}
        </div>
      </Section>
    </div>
  )
}

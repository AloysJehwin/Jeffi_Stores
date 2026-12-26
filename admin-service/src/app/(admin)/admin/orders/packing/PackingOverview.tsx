'use client'

import { useTranslations } from 'next-intl'
import { Card, Kpi, PAYMENT_STATUS, StatusBadge } from '@/components/admin/kit'
import { badgeCls } from '@/components/admin/kit/tones'
import { useOverviewData } from '@/components/admin/overview/kit'
import type { HoldRow } from '@/lib/packing/holds'
import type { QueueRow } from '@/lib/packing/queue'
import PackingOverviewSkeleton, { packingKpis } from './PackingOverviewSkeleton'
import { ageLabel } from './packing-api'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import Ltr from '@/components/ui/Ltr'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'

interface Overview {
  counts: { toPack: number; onHold: number; packed: number; awaitingPickup: number; handedOver: number; cod: number }
  queue: QueueRow[]
  holds: HoldRow[]
}

// i18n-keys: admin.packing.overview.kpi.*
// i18n-keys: admin.packing.overview.sub.*

/** The station at a glance for one warehouse: counts, then the oldest waiting and held orders. */
export default function PackingOverview({ warehouseId, onOpen }: { warehouseId: string; onOpen: (view: 'bench' | 'hold') => void }) {
  const t = useTranslations('admin.packing')
  const india = useStoreIsIndia()
  const { data, error, loading } = useOverviewData<Overview>(`/api/admin/packing/overview?warehouseId=${encodeURIComponent(warehouseId)}`)
  if (loading && !data) return <PackingOverviewSkeleton india={india} />
  return (
    <div className="space-y-3">
      {error && <p className="[overflow-wrap:anywhere] text-sm text-red-500">{error}</p>}
      {data && (
        <>
          <WidgetArea area="orders.packing.overview.kpis">
            {packingKpis(india).map(k => (
              <Kpi key={k} label={t(`overview.kpi.${k}`)} value={String(data.counts[k])} sub={t(`overview.sub.${k}`)} highlight={k === 'onHold' && data.counts.onHold > 0} />
            ))}
          </WidgetArea>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={t('overview.waiting')} action={<button type="button" onClick={() => onOpen('bench')} className="text-xs font-medium text-accent-600 hover:underline">{t('overview.open')}</button>}>
              {data.queue.length === 0 ? (
                <p className="text-sm text-foreground-muted">{t('overview.allClear')}</p>
              ) : (
                <ul className="divide-y divide-border-default">
                  {data.queue.map(q => (
                    <li key={q.id} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground"><Ltr>{q.orderNumber}</Ltr></p>
                        <p className="truncate text-xs text-foreground-muted">{[q.firstName, q.city].filter(Boolean).join(' · ')}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 text-xs text-foreground-muted">
                        {q.isCod && <span className={badgeCls('amber')}>{t('badge.cod')}</span>}
                        {q.unpaid && <StatusBadge status="unpaid" map={PAYMENT_STATUS} />}
                        {t('queue.items', { count: q.units })}
                        <span>{ageLabel(q.ageMinutes)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title={t('overview.held')} action={<button type="button" onClick={() => onOpen('hold')} className="text-xs font-medium text-accent-600 hover:underline">{t('overview.viewHolds')}</button>}>
              {data.holds.length === 0 ? (
                <p className="text-sm text-foreground-muted">{t('overview.noneHeld')}</p>
              ) : (
                <ul className="divide-y divide-border-default">
                  {data.holds.map(h => (
                    <li key={h.sessionId} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground"><Ltr>{h.orderNumber}</Ltr></p>
                        <p className="truncate text-xs text-foreground-muted">{h.customerName}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5 text-xs text-foreground-muted">
                        {h.reason && <span className={badgeCls('amber')}>{t(`hold.reasons.${h.reason}`)}</span>}
                        <span>{ageLabel(h.ageMinutes)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

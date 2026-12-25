import { useTranslations } from 'next-intl'
import { Card, Field, Fields } from '@/components/admin/kit/layout'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { CapacityView } from '@controller/lib/infrastructure/load'
import { FlagshipBadge } from '@controller/components/admin/ecom/cells'
import UsageBar from './UsageBar'
import { cloudLabel, cores, gib } from './format'

/** Headroom per cloud: the vCPU quota (where known) against the cluster's servers there, what pods reserve and the stores it holds. */
export default function CapacityPanel({ capacity, connected }: { capacity: CapacityView; connected: boolean }) {
  const t = useTranslations('controller.console')
  return (
    <div className="space-y-4">
      <WidgetArea area="console.infrastructure.capacity" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {capacity.clouds.map(c => {
          const q = c.quota
          return (
            <Card key={c.cloud} title={cloudLabel(t, c.cloud)} hint={q.source ? t('infrastructure.capacity.quotaFrom', { source: q.source }) : t('infrastructure.capacity.noQuota')}>
              <div className="space-y-4">
                <div>
                  <p className="mb-1.5 text-xs text-foreground-muted">{q.label}</p>
                  {q.limit == null ? (
                    <p className="text-sm text-foreground">
                      {q.used == null
                        ? t.rich('infrastructure.capacity.unknownNotConnected', { muted: chunks => <span className="text-foreground-muted">{chunks}</span> })
                        : t.rich('infrastructure.capacity.unknownInUse', { used: cores(q.used), muted: chunks => <span className="text-foreground-muted">{chunks}</span> })}
                    </p>
                  ) : (
                    <UsageBar
                      part={q.used}
                      whole={q.limit}
                      label={
                        q.used == null
                          ? t('infrastructure.capacity.allowedUseUnknown', { limit: String(q.limit) })
                          : t('infrastructure.capacity.usedOfLimit', { used: cores(q.used), limit: String(q.limit), left: cores(q.headroom) })
                      }
                    />
                  )}
                </div>
                <Fields cols={2}>
                  {c.stores != null && (
                    <Field
                      label={t('infrastructure.capacity.stores')}
                      value={
                        <span className="inline-flex items-center gap-1.5">
                          {c.stores}
                          {c.flagship && <FlagshipBadge />}
                        </span>
                      }
                      span={2}
                    />
                  )}
                  <Field
                    label={t('infrastructure.capacity.cpuReserved')}
                    value={c.cpu ? <UsageBar part={c.cpu.requested} whole={c.cpu.allocatable} label={t('infrastructure.capacity.coresOf', { requested: cores(c.cpu.requested), allocatable: cores(c.cpu.allocatable) })} /> : '—'}
                  />
                  <Field
                    label={t('infrastructure.capacity.memoryReserved')}
                    value={c.memory ? <UsageBar part={c.memory.requested} whole={c.memory.allocatable} label={t('infrastructure.capacity.memoryOf', { requested: gib(c.memory.requested), allocatable: gib(c.memory.allocatable) })} /> : '—'}
                  />
                </Fields>
              </div>
            </Card>
          )
        })}
      </WidgetArea>
      <WidgetArea area="console.infrastructure.pool" kind="blocks" cols={1}>
      <Card key="shared_pool" title={t('infrastructure.capacity.sharedPool')} hint={t('infrastructure.capacity.sharedPoolHint')}>
        {capacity.pool ? (
          <Fields cols={3}>
            <Field label={t('infrastructure.capacity.poolReady')} value={t('infrastructure.capacity.readyOf', { ready: capacity.pool.ready, total: capacity.pool.nodes })} />
            <Field label={t('infrastructure.capacity.storesOnPool')} value={<UsageBar part={capacity.pool.stores} whole={capacity.pool.capacity} label={t('infrastructure.capacity.seatsOf', { stores: capacity.pool.stores, capacity: capacity.pool.capacity })} />} />
            <Field label={t('infrastructure.capacity.seatsLeft')} value={String(Math.max(0, capacity.pool.capacity - capacity.pool.stores))} />
          </Fields>
        ) : (
          <p className="text-sm text-foreground-muted">{connected ? t('infrastructure.capacity.noPoolServers') : t('infrastructure.capacity.poolUnknown')}</p>
        )}
      </Card>
      </WidgetArea>
    </div>
  )
}

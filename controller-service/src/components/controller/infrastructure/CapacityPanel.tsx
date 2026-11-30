import { Card, Field, Fields } from '@/components/admin/kit/layout'
import type { CapacityView } from '@controller/lib/infrastructure/load'
import UsageBar from './UsageBar'
import { CLOUD_LABEL, cores, gib } from './format'

/** Headroom per cloud: the vCPU quota (where known) against the cluster's servers there, and what pods reserve. */
export default function CapacityPanel({ capacity, connected }: { capacity: CapacityView; connected: boolean }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {capacity.clouds.map(c => {
          const q = c.quota
          return (
            <Card key={c.cloud} title={CLOUD_LABEL[c.cloud]} hint={q.source ? `Quota from ${q.source}` : 'No quota recorded'}>
              <div className="space-y-4">
                <div>
                  <p className="mb-1.5 text-xs text-foreground-muted">{q.label}</p>
                  {q.limit == null ? (
                    <p className="text-sm text-foreground">
                      Unknown <span className="text-foreground-muted">· {q.used == null ? 'cluster not connected' : `${cores(q.used)} in use by the cluster's servers`}</span>
                    </p>
                  ) : (
                    <UsageBar
                      part={q.used}
                      whole={q.limit}
                      label={q.used == null ? `${q.limit} allowed · use unknown (cluster not connected)` : `${cores(q.used)} of ${q.limit} used · ${cores(q.headroom)} left`}
                    />
                  )}
                </div>
                <Fields cols={2}>
                  <Field
                    label="CPU reserved by pods"
                    value={c.cpu ? <UsageBar part={c.cpu.requested} whole={c.cpu.allocatable} label={`${cores(c.cpu.requested)} of ${cores(c.cpu.allocatable)} cores`} /> : '—'}
                  />
                  <Field
                    label="Memory reserved by pods"
                    value={c.memory ? <UsageBar part={c.memory.requested} whole={c.memory.allocatable} label={`${gib(c.memory.requested)} of ${gib(c.memory.allocatable)}`} /> : '—'}
                  />
                </Fields>
              </div>
            </Card>
          )
        })}
      </div>
      <Card title="Shared pool" hint="Basic stores share pool servers; each server holds a fixed number of stores.">
        {capacity.pool ? (
          <Fields cols={3}>
            <Field label="Pool servers ready" value={`${capacity.pool.ready} of ${capacity.pool.nodes}`} />
            <Field label="Stores on the pool" value={<UsageBar part={capacity.pool.stores} whole={capacity.pool.capacity} label={`${capacity.pool.stores} of ${capacity.pool.capacity} seats`} />} />
            <Field label="Seats left" value={String(Math.max(0, capacity.pool.capacity - capacity.pool.stores))} />
          </Fields>
        ) : (
          <p className="text-sm text-foreground-muted">{connected ? 'No pool servers.' : 'Unknown: the cluster is not connected.'}</p>
        )}
      </Card>
    </div>
  )
}

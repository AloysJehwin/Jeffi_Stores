'use client'

import { ChartCard, TrendLines } from '@/components/admin/kit/charts'
import type { DayStat, StatError } from '@controller/lib/outreach/workflows/insights'

export const fmtMs = (ms: number | null | undefined) => (ms == null ? '-' : ms < 1000 ? `${ms}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 60_000)}m`)
export const pct = (r: number) => `${(r * 100).toFixed(r > 0 && r < 0.1 ? 1 : 0)}%`

/** Runs started and failed per day. */
export function RunsTrend({ series }: { series: DayStat[] }) {
  return (
    <ChartCard title="Runs per day" hint="Asia/Kolkata days">
      <TrendLines
        months={series.map(d => d.day)}
        granularity="day"
        ariaLabel="Runs started and failed per day."
        lines={[
          { key: 'started', label: 'Started', color: 'rgb(59 130 246)', points: series.map(d => d.started) },
          { key: 'failed', label: 'Failed', color: 'rgb(239 68 68)', points: series.map(d => d.failed) },
        ]}
      />
    </ChartCard>
  )
}

/** Failure rate per day, in percent. */
export function FailureTrend({ series }: { series: DayStat[] }) {
  return (
    <ChartCard title="Failure rate" hint="percent of runs started that day">
      <TrendLines
        months={series.map(d => d.day)}
        granularity="day"
        ariaLabel="Failure rate per day."
        lines={[{ key: 'rate', label: 'Failure rate', color: 'rgb(239 68 68)', points: series.map(d => (d.started ? Math.round((d.failed / d.started) * 1000) / 10 : 0)) }]}
      />
    </ChartCard>
  )
}

export function SlowestNodes({ nodes }: { nodes: { nodeId: string; nodeType: string; count: number; avgMs: number; p95Ms: number }[] }) {
  const max = Math.max(1, ...nodes.map(n => n.avgMs))
  return (
    <ChartCard title="Slowest nodes" hint="last 7 days, average">
      {nodes.length ? (
        <ul className="space-y-2">
          {nodes.map(n => (
            <li key={n.nodeId} className="text-xs">
              <div className="flex justify-between gap-2">
                <span className="min-w-0 truncate text-foreground">{n.nodeId} <span className="text-foreground-muted">{n.nodeType}</span></span>
                <span className="shrink-0 tabular-nums text-foreground-muted">{fmtMs(n.avgMs)} avg · {fmtMs(n.p95Ms)} p95 · {n.count}x</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-secondary">
                <div className="h-full rounded-full bg-accent-500" style={{ width: `${Math.max(2, (n.avgMs / max) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-foreground-muted py-8 text-center">No steps in the last 7 days.</p>
      )}
    </ChartCard>
  )
}

export function CommonErrors({ errors }: { errors: StatError[] }) {
  return (
    <ChartCard title="Most common errors" hint="failed steps in this range">
      {errors.length ? (
        <ul className="divide-y divide-border-default">
          {errors.map(e => (
            <li key={`${e.nodeId}|${e.error}`} className="flex items-start justify-between gap-3 py-2 text-xs">
              <span className="min-w-0">
                <span className="block break-words text-foreground">{e.error || 'No message'}</span>
                <span className="text-foreground-muted">{e.nodeId} · {e.nodeType}</span>
              </span>
              <span className="shrink-0 tabular-nums font-semibold text-foreground">{e.count}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-foreground-muted py-8 text-center">No failed steps in this range.</p>
      )}
    </ChartCard>
  )
}

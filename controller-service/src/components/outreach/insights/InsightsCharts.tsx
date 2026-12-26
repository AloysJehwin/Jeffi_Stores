'use client'

import { useTranslations } from 'next-intl'
import { ChartCard, TrendLines } from '@/components/admin/kit/charts'
import type { DayStat, StatError } from '@controller/lib/outreach/workflows/insights'

// i18n-keys: controller.workflows.insights.duration.*
export type MsWords = (unit: 'ms' | 'seconds' | 'minutes', value: string) => string
const MS_UNITS = { ms: 'ms', seconds: 's', minutes: 'm' }
export const fmtMs = (ms: number | null | undefined, words: MsWords = (unit, value) => `${value}${MS_UNITS[unit]}`) =>
  ms == null ? '-' : ms < 1000 ? words('ms', String(ms)) : ms < 60_000 ? words('seconds', (ms / 1000).toFixed(1)) : words('minutes', String(Math.round(ms / 60_000)))
export const pct = (r: number) => `${(r * 100).toFixed(r > 0 && r < 0.1 ? 1 : 0)}%`

/** Runs started and failed per day. */
export function RunsTrend({ series }: { series: DayStat[] }) {
  const tc = useTranslations('controller.workflows.insights.charts')
  return (
    <ChartCard title={tc('runsPerDay')} hint={tc('runsPerDayHint')}>
      <TrendLines
        months={series.map(d => d.day)}
        granularity="day"
        unit="count"
        ariaLabel={tc('runsPerDayAria')}
        lines={[
          { key: 'started', label: tc('started'), color: 'rgb(59 130 246)', points: series.map(d => d.started) },
          { key: 'failed', label: tc('failed'), color: 'rgb(239 68 68)', points: series.map(d => d.failed) },
        ]}
      />
    </ChartCard>
  )
}

/** Failure rate per day, in percent. */
export function FailureTrend({ series }: { series: DayStat[] }) {
  const tc = useTranslations('controller.workflows.insights.charts')
  return (
    <ChartCard title={tc('failureRate')} hint={tc('failureRateHint')}>
      <TrendLines
        months={series.map(d => d.day)}
        granularity="day"
        unit="percent"
        ariaLabel={tc('failureRateAria')}
        lines={[{ key: 'rate', label: tc('failureRate'), color: 'rgb(239 68 68)', points: series.map(d => (d.started ? Math.round((d.failed / d.started) * 1000) / 10 : 0)) }]}
      />
    </ChartCard>
  )
}

export function SlowestNodes({ nodes }: { nodes: { nodeId: string; nodeType: string; count: number; avgMs: number; p95Ms: number }[] }) {
  const tc = useTranslations('controller.workflows.insights.charts')
  const td = useTranslations('controller.workflows.insights.duration')
  const ms = (value: number) => fmtMs(value, (unit, v) => td(unit, { value: v }))
  const max = Math.max(1, ...nodes.map(n => n.avgMs))
  return (
    <ChartCard title={tc('slowest')} hint={tc('slowestHint')}>
      {nodes.length ? (
        <ul className="space-y-2">
          {nodes.map(n => (
            <li key={n.nodeId} className="text-xs">
              <div className="flex flex-wrap justify-between gap-x-2">
                <span className="min-w-0 flex-1 basis-32 truncate text-foreground" title={`${n.nodeId} ${n.nodeType}`}>{n.nodeId} <span className="text-foreground-muted">{n.nodeType}</span></span>
                <span className="shrink-0 tabular-nums text-foreground-muted">{tc('slowestRow', { avg: ms(n.avgMs), p95: ms(n.p95Ms), count: n.count })}</span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-surface-secondary">
                <div className="h-full rounded-full bg-accent-500" style={{ width: `${Math.max(2, (n.avgMs / max) * 100)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-foreground-muted py-8 text-center">{tc('noSteps')}</p>
      )}
    </ChartCard>
  )
}

export function CommonErrors({ errors }: { errors: StatError[] }) {
  const tc = useTranslations('controller.workflows.insights.charts')
  return (
    <ChartCard title={tc('errors')} hint={tc('errorsHint')}>
      {errors.length ? (
        <ul className="divide-y divide-border-default">
          {errors.map(e => (
            <li key={`${e.nodeId}|${e.error}`} className="flex items-start justify-between gap-3 py-2 text-xs">
              <span className="min-w-0 break-words">
                <span className="block break-words text-foreground">{e.error || tc('noMessage')}</span>
                <span className="text-foreground-muted">{e.nodeId} · {e.nodeType}</span>
              </span>
              <span className="shrink-0 tabular-nums font-semibold text-foreground">{e.count}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-foreground-muted py-8 text-center">{tc('noErrors')}</p>
      )}
    </ChartCard>
  )
}

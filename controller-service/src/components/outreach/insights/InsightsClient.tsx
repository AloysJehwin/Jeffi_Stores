'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Kpi } from '@/components/admin/kit/core'
import AdminSelect from '@/components/admin/AdminSelect'
import { Card } from '@/components/admin/kit/layout'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { MiniStat } from '@/components/admin/kit/stats'
import { ErrorState } from '@/components/admin/kit/states'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import type { Insights } from '@controller/lib/outreach/workflows/insights'
import { WF_API } from '../workflows/types'
import { CommonErrors, FailureTrend, RunsTrend, SlowestNodes, fmtMs, pct } from './InsightsCharts'

// i18n-keys: controller.workflows.insights.duration.*
const RANGES = [7, 30, 90] as const
const BAD = 'text-red-600 dark:text-red-400'

/** The Insights tab: how one workflow or all of them are doing over time (from the daily stats, so past the retention window), and the worker's health. */
export default function InsightsClient() {
  const ti = useTranslations('controller.workflows.insights')
  const ms = (value: number | null | undefined) => fmtMs(value, (unit, v) => ti(`duration.${unit}`, { value: v }))
  const [workflows, setWorkflows] = useState<{ id: string; name: string }[]>([])
  const [workflowId, setWorkflowId] = useState('')
  const [days, setDays] = useState<number>(30)
  const [data, setData] = useState<Insights | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // Only the latest filter's answer lands.
  const seq = useRef(0)

  useEffect(() => {
    api<{ workflows?: { id: string; name: string }[] }>(WF_API).then(({ ok, data }) => ok && setWorkflows(data.workflows ?? []))
  }, [])
  const load = useCallback(async () => {
    const qs = new URLSearchParams({ days: String(days), ...(workflowId ? { workflowId } : {}) })
    const id = ++seq.current
    setLoading(true)
    const { ok, data } = await api<{ insights: Insights }>(`${WF_API}/insights?${qs}`)
    if (id !== seq.current) return
    setLoading(false)
    if (!ok) return setError(data.error || ti('loadFailed'))
    setError(null)
    setData(data.insights)
  }, [days, workflowId, ti])
  useEffect(() => {
    load()
  }, [load])

  if (error) return <ErrorState title={ti('loadFailed')} body={error} />
  const t = data?.totals
  const h = data?.health
  return (
    <div className="space-y-5 max-md:space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <AdminSelect ariaLabel={ti('workflowAria')} className="w-64 max-w-full" value={workflowId} onChange={setWorkflowId} options={[{ value: '', label: ti('allWorkflows') }, ...workflows.map(w => ({ value: w.id, label: w.name }))]} />
        <AdminSelect ariaLabel={ti('rangeAria')} className="w-40" value={String(days)} onChange={v => setDays(Number(v))} options={RANGES.map(d => ({ value: String(d), label: ti('lastDays', { days: d }) }))} />
      </div>

      <ListBusy nav={false} busy={loading} dim={!!data}>
        {!data || !t || !h ? (
          <p className="text-sm text-foreground-muted">{ti('loading')}</p>
        ) : (
          <div className="space-y-5 max-md:space-y-4">
            <WidgetArea area="console.workflows.insights.kpis">
              <Kpi key="runs_started" label={ti('runsStarted')} value={String(t.started)} sub={ti('completedCancelled', { completed: t.completed, cancelled: t.cancelled })} />
              <Kpi key="failure_rate" label={ti('failureRate')} value={pct(t.failureRate)} sub={ti('failedCount', { count: t.failed })} highlight={t.failureRate >= 0.1} />
              <Kpi key="median" label={ti('median')} value={ms(t.p50Ms)} sub={ti('highestDay')} />
              <Kpi key="p95" label={ti('p95')} value={ms(t.p95Ms)} sub={ti('highestDay')} />
              <Kpi key="steps" label={ti('steps')} value={String(t.steps)} />
            </WidgetArea>
            <WidgetArea area="console.workflows.insights.charts" kind="blocks" cols={2} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <RunsTrend key="runs_trend" series={data.series} />
              <FailureTrend key="failure_trend" series={data.series} />
              <SlowestNodes key="slowest_nodes" nodes={data.slowestNodes} />
              <CommonErrors key="common_errors" errors={data.errors} />
            </WidgetArea>
            <WidgetArea area="console.workflows.insights.health" kind="blocks" cols={1}>
              <Card key="health" title={ti('health')} hint={ti('healthHint')}>
                <MiniStat label={ti('lag')} value={ms(h.lagSeconds * 1000)} tone={h.lagSeconds > 600 ? BAD : undefined} />
                <MiniStat label={ti('stepsPerMinute')} value={String(h.advancesPerMinute)} />
                <MiniStat label={ti('leaseLosses')} value={String(h.leaseLosses)} />
                <MiniStat label={ti('poisonRuns')} value={String(h.poisonRuns)} tone={h.poisonRuns ? BAD : undefined} />
                <MiniStat label={ti('inboxPending')} value={String(h.inbox.pending)} />
                <MiniStat label={ti('inboxUnmatched')} value={String(h.inbox.unmatched)} />
              </Card>
            </WidgetArea>
          </div>
        )}
      </ListBusy>
    </div>
  )
}

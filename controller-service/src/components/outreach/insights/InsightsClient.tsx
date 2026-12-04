'use client'

import { useCallback, useEffect, useState } from 'react'
import { api, inputCls, Kpi, KpiGrid } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { MiniStat } from '@/components/admin/kit/stats'
import { ErrorState } from '@/components/admin/kit/states'
import type { Insights } from '@controller/lib/outreach/workflows/insights'
import { WF_API } from '../workflows/types'
import { CommonErrors, FailureTrend, RunsTrend, SlowestNodes, fmtMs, pct } from './InsightsCharts'

const RANGES = [7, 30, 90] as const
const BAD = 'text-red-600 dark:text-red-400'

/** The Insights tab: how one workflow or all of them are doing over time (from the daily stats, so past the retention window), and the worker's health. */
export default function InsightsClient() {
  const [workflows, setWorkflows] = useState<{ id: string; name: string }[]>([])
  const [workflowId, setWorkflowId] = useState('')
  const [days, setDays] = useState<number>(30)
  const [data, setData] = useState<Insights | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<{ workflows?: { id: string; name: string }[] }>(WF_API).then(({ ok, data }) => ok && setWorkflows(data.workflows ?? []))
  }, [])
  const load = useCallback(async () => {
    const qs = new URLSearchParams({ days: String(days), ...(workflowId ? { workflowId } : {}) })
    const { ok, data } = await api<{ insights: Insights }>(`${WF_API}/insights?${qs}`)
    if (!ok) return setError(data.error || 'Could not load the insights')
    setError(null)
    setData(data.insights)
  }, [days, workflowId])
  useEffect(() => {
    load()
  }, [load])

  if (error) return <ErrorState title="Could not load the insights" body={error} />
  const t = data?.totals
  const h = data?.health
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Workflow" className={`${inputCls} max-w-xs`} value={workflowId} onChange={e => setWorkflowId(e.target.value)}>
          <option value="">All workflows</option>
          {workflows.map(w => (
            <option key={w.id} value={w.id}>{w.name}</option>
          ))}
        </select>
        <select aria-label="Range" className={`${inputCls} w-auto`} value={days} onChange={e => setDays(Number(e.target.value))}>
          {RANGES.map(d => (
            <option key={d} value={d}>Last {d} days</option>
          ))}
        </select>
      </div>

      {!data || !t || !h ? (
        <p className="text-sm text-foreground-muted">Loading...</p>
      ) : (
        <>
          <KpiGrid>
            <Kpi label="Runs started" value={String(t.started)} sub={`${t.completed} completed · ${t.cancelled} cancelled`} />
            <Kpi label="Failure rate" value={pct(t.failureRate)} sub={`${t.failed} failed`} highlight={t.failureRate >= 0.1} />
            <Kpi label="Median duration" value={fmtMs(t.p50Ms)} sub="highest day" />
            <Kpi label="p95 duration" value={fmtMs(t.p95Ms)} sub="highest day" />
            <Kpi label="Steps" value={String(t.steps)} />
          </KpiGrid>
          <div className="grid gap-4 lg:grid-cols-2">
            <RunsTrend series={data.series} />
            <FailureTrend series={data.series} />
            <SlowestNodes nodes={data.slowestNodes} />
            <CommonErrors errors={data.errors} />
          </div>
          <Card title="Worker health" hint="the engine behind every workflow">
            <MiniStat label="Lag (oldest overdue run)" value={fmtMs(h.lagSeconds * 1000)} tone={h.lagSeconds > 600 ? BAD : undefined} />
            <MiniStat label="Steps per minute (last 10 min)" value={String(h.advancesPerMinute)} />
            <MiniStat label="Lease losses (last hour)" value={String(h.leaseLosses)} />
            <MiniStat label="Poison runs (3+ failed advances)" value={String(h.poisonRuns)} tone={h.poisonRuns ? BAD : undefined} />
            <MiniStat label="Inbox pending" value={String(h.inbox.pending)} />
            <MiniStat label="Inbox unmatched" value={String(h.inbox.unmatched)} />
          </Card>
        </>
      )}
    </div>
  )
}

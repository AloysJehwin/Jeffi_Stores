'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { PeriodBar, usePeriod } from '@/components/admin/kit/period'
import { ErrorState } from '@/components/admin/kit/states'
import type { KpiReport } from '@controller/lib/outreach/kpis/report'
import { WF_API } from '../workflows/types'
import CallCharts from './CallCharts'
import CallKpis from './CallKpis'
import ChannelKpis from './ChannelKpis'
import KpiFilters, { NO_FILTERS, type KpiFilterValues } from './KpiFilters'
import KpiTables from './KpiTables'
import RunKpis from './RunKpis'

/** Outreach KPIs for a period against the one before: calls first, then the other channels and the runs. `workflowId`: one workflow's page. */
export default function KpisClient({ workflowId }: { workflowId?: string }) {
  const t = useTranslations('controller.workflows.kpis')
  const [period, setPeriod] = usePeriod('30d')
  const [filters, setFilters] = useState<KpiFilterValues>({ ...NO_FILTERS, workflowId: workflowId ?? '' })
  const [data, setData] = useState<KpiReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // Only the latest filter's answer lands.
  const seq = useRef(0)

  const load = useCallback(async () => {
    const qs = new URLSearchParams({ from: period.from, to: period.to })
    for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, v)
    const id = ++seq.current
    setLoading(true)
    const { ok, data } = await api<{ kpis: KpiReport }>(`${WF_API}/kpis?${qs}`)
    if (id !== seq.current) return
    setLoading(false)
    if (!ok) return setError(data.error || t('loadFailed'))
    setError(null)
    setData(data.kpis)
  }, [period.from, period.to, filters, t])
  useEffect(() => {
    load()
  }, [load])

  const name = workflowId ? data?.options.workflows.find(w => w.id === workflowId)?.name : null
  return (
    <div className="space-y-5 max-md:space-y-4">
      {name && <p className="text-sm font-semibold text-foreground">{name}</p>}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <KpiFilters value={filters} options={data?.options ?? null} onChange={setFilters} fixedWorkflow={!!workflowId} />
        <PeriodBar value={period} onChange={setPeriod} onRefresh={load} busy={loading} />
      </div>
      {error ? (
        <ErrorState title={t('loadFailed')} body={error} />
      ) : (
        <ListBusy nav={false} busy={loading} dim={!!data}>
          {!data ? (
            <p className="text-sm text-foreground-muted">{t('loading')}</p>
          ) : (
            <div className="space-y-6">
              <CallKpis calls={data.calls} previous={data.previousCalls} />
              <CallCharts report={data} />
              <KpiTables report={data} oneWorkflow={!!filters.workflowId} />
              <ChannelKpis channels={data.channels} />
              <RunKpis runs={data.runs} previous={data.previousRuns} />
            </div>
          )}
        </ListBusy>
      )}
    </div>
  )
}

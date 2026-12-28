'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { PeriodBar, usePeriod } from '@/components/admin/kit/period'
import { ErrorState } from '@/components/admin/kit/states'
import type { WorkflowProfile } from '@controller/lib/outreach/kpis/profile'
import type { KpiReport } from '@controller/lib/outreach/kpis/report'
import { WF_API } from '../workflows/types'
import { kpiAreas } from './areas'
import CallCharts from './CallCharts'
import CallKpis from './CallKpis'
import ChannelKpis from './ChannelKpis'
import KpiFilters, { NO_FILTERS, type KpiFilterValues } from './KpiFilters'
import KpiTables from './KpiTables'
import ResultKpis from './ResultKpis'
import RunKpis from './RunKpis'
import StepKpis from './StepKpis'

const reaches = (p: WorkflowProfile) => p.calls || p.whatsapp || p.sms || p.email || p.showcase

/**
 * Outreach KPIs for a period against the one before: calls first, then the other channels and the runs.
 * `workflowId`: one workflow's page, with its own cards. With a workflow in view: its results and steps first, and only
 * the channels it uses (calls too).
 */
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
  const area = kpiAreas(workflowId)
  const wf = data?.workflow ?? null
  const showResults = !!wf && (reaches(wf.profile) || [wf.results, wf.previousResults].some(r => r.previews || r.claimed || r.paid))
  const showCalls = !wf || wf.profile.calls || !!data?.calls.calls || !!data?.previousCalls.calls
  return (
    <div className="space-y-5 max-md:space-y-4">
      <PeriodBar value={period} onChange={setPeriod} onRefresh={load} busy={loading} />
      {name && <p className="text-sm font-semibold text-foreground">{name}</p>}
      <KpiFilters value={filters} options={data?.options ?? null} onChange={setFilters} fixedWorkflow={!!workflowId} />
      {error ? (
        <ErrorState title={t('loadFailed')} body={error} />
      ) : (
        <ListBusy nav={false} busy={loading} dim={!!data}>
          {!data ? (
            <p className="text-sm text-foreground-muted">{t('loading')}</p>
          ) : (
            <div className="space-y-6">
              {showResults && wf && <ResultKpis kpis={wf} area={area} />}
              {wf && <StepKpis steps={wf.steps} area={area} />}
              {showCalls && (
                <>
                  <CallKpis calls={data.calls} previous={data.previousCalls} area={area} />
                  <CallCharts report={data} area={area} />
                  <KpiTables report={data} oneWorkflow={!!filters.workflowId} area={area} />
                </>
              )}
              {data.channels.length > 0 && <ChannelKpis channels={data.channels} area={area} />}
              <RunKpis runs={data.runs} previous={data.previousRuns} area={area} />
            </div>
          )}
        </ListBusy>
      )}
    </div>
  )
}

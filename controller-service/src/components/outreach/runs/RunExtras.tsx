'use client'

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import type { RunExtras as Extras } from '@controller/lib/outreach/workflows/runs'
import type { WorkflowGraph, WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { WF_API } from '../workflows/types'
import BranchLanes from './BranchLanes'
import InboxEvents from './InboxEvents'
import RunAnnotation from './RunAnnotation'
import RunMetaTable from './RunMetaTable'
import StepData from './StepData'

const POLL_MS = 4000

/**
 * What the run page shows besides the timeline: note and tags, saved run data, step input/output, parallel branches and the
 * inbox events. It reads its own endpoint and, while the run is open, refreshes every few seconds; it stops once the run is
 * finished or the tab is hidden.
 */
export default function RunExtras({ runId, open = false, steps = [], graph = null }: { runId: string; open?: boolean; steps?: WorkflowStepRow[]; graph?: WorkflowGraph | null }) {
  const [x, setX] = useState<Extras | null>(null)
  const [error, setError] = useState<string | null>(null)
  const labelOf = useCallback((id: string) => graph?.nodes.find(n => n.id === id)?.label?.trim() || id, [graph])

  const load = useCallback(async () => {
    const { ok, data } = await api<Extras>(`${WF_API}/runs/${runId}/extras`)
    if (!ok) return setError(data.error || 'Could not load the run details')
    setError(null)
    setX({ annotation: data.annotation ?? null, meta: data.meta ?? {}, events: data.events ?? [], branches: data.branches ?? [] })
  }, [runId])

  useEffect(() => {
    setX(null)
    load()
  }, [load])
  useEffect(() => {
    if (!open) return
    const t = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') load()
    }, POLL_MS)
    return () => clearInterval(t)
  }, [open, load])
  // One more read when the run closes: events delivered as it finished are not in the last poll.
  const [wasOpen, setWasOpen] = useState(open)
  useEffect(() => {
    if (wasOpen && !open) load()
    setWasOpen(open)
  }, [open, wasOpen, load])

  if (error) return <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
  if (!x) return null
  const hasMeta = Object.keys(x.meta).length > 0
  return (
    <>
      <Card title="Notes" hint="Notes and tags keep a run past the retention period and make it easy to find.">
        <RunAnnotation runId={runId} annotation={x.annotation} onSaved={a => setX(cur => (cur ? { ...cur, annotation: a } : cur))} />
      </Card>
      {hasMeta && (
        <Card title="Run data">
          <RunMetaTable meta={x.meta} />
        </Card>
      )}
      {steps.length > 0 && (
        <Card title="Step data" hint="Input and output of each step.">
          <StepData steps={steps} labelOf={labelOf} />
        </Card>
      )}
      {x.branches.length > 0 && (
        <Card title="Parallel branches">
          <BranchLanes branches={x.branches} labelOf={labelOf} />
        </Card>
      )}
      <Card title="Events">
        <InboxEvents events={x.events} />
      </Card>
    </>
  )
}

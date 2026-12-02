'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, when } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'
import { RunsRows, RunView } from '../workflows/RunsPanel'
import { WF_API, type WorkflowDetail } from '../workflows/types'
import { EXEC_API, EXEC_STATUS_LABEL, EXEC_STATUS_TONE, REPEAT_LABEL, type ExecutionDetailData } from './types'

const OPEN_EXEC = ['scheduled', 'starting', 'running']

/** One execution: its progress, its runs (open one for the graph and step log) and Cancel. */
export default function ExecutionDetail({ executionId, onClose, onChanged }: { executionId: string; onClose: () => void; onChanged?: () => void }) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [d, setD] = useState<ExecutionDetailData | null>(null)
  const [versions, setVersions] = useState<WorkflowDetail['versions']>([])
  const [error, setError] = useState<string | null>(null)
  const [runId, setRunId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const workflowId = d?.execution.workflowId

  const load = useCallback(async () => {
    const { ok, data } = await api<ExecutionDetailData>(`${EXEC_API}/${executionId}`)
    if (!ok) return setError(data.error || 'Could not load the execution')
    setError(null)
    setD(data)
  }, [executionId])
  useEffect(() => {
    load()
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [load])
  useEffect(() => {
    if (!workflowId) return
    api<WorkflowDetail>(`${WF_API}/${workflowId}`).then(({ ok, data }) => ok && setVersions(data.versions ?? []))
  }, [workflowId])

  const graphFor = useCallback((versionId: string): WorkflowGraph | null => versions.find(v => v.id === versionId)?.graph ?? null, [versions])

  async function cancel() {
    setBusy(true)
    const { ok, data } = await api(`${EXEC_API}/${executionId}/cancel`, { method: 'POST' })
    setBusy(false)
    setConfirming(false)
    if (!ok) return toast.error(data.error || 'Could not cancel the execution')
    toast.success('Execution cancelled')
    await load()
    onChanged?.()
  }

  const closeBtn = <IconButton icon={X} label="Close execution" onClick={onClose} />
  if (error) return <Card title="Execution" action={closeBtn}><p className="text-sm text-red-600 dark:text-red-400">{error}</p></Card>
  if (!d) return <div className="h-48 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const e = d.execution
  const open = OPEN_EXEC.includes(e.status)
  const c = e.counts
  const currentGraph = (() => {
    const v = d.runs[0]?.version_id
    return v ? graphFor(v) : null
  })()

  return (
    <div className="space-y-4" data-testid="execution-detail">
      <Card
        title={e.workflowName}
        hint={`${e.mode === 'test' ? 'Test' : 'Production'} execution · v${e.version} · started ${when(e.startedAt ?? e.createdAt)}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={EXEC_STATUS_TONE[e.status]}>{EXEC_STATUS_LABEL[e.status]}</Badge>
            <IconButton icon={RefreshCw} label="Refresh execution" onClick={load} />
            {canWrite && open && (confirming ? (
              <button type="button" className={`${btnGhost} !h-7 text-xs`} disabled={busy} onClick={cancel}>
                Confirm cancel
              </button>
            ) : (
              <button type="button" className={btnGhost} onClick={() => setConfirming(true)}>
                Cancel execution
              </button>
            ))}
            {closeBtn}
          </div>
        }
      >
        <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
          {([['Started', `${e.started} of ${e.total}`], ['Running', c.running], ['Waiting', c.waiting], ['Completed', c.completed], ['Failed', c.failed]] as const).map(([k, v]) => (
            <div key={k} className="rounded-lg bg-surface-secondary px-2 py-1.5">
              <dd className="text-sm font-semibold text-foreground">{v}</dd>
              <dt className="text-[11px] text-foreground-muted">{k}</dt>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-foreground-muted">
          {[e.source.kind === 'list' ? `List: ${e.source.listName ?? e.source.listId}` : `${e.total} row${e.total === 1 ? '' : 's'}`, e.scheduledAt ? `Scheduled ${when(e.scheduledAt)}` : null, e.repeat && e.repeat !== 'none' ? REPEAT_LABEL[e.repeat] : null, e.createdBy ? `By ${e.createdBy}` : null].filter(Boolean).join(' · ')}
        </p>
        {e.error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{e.error}</p>}
      </Card>

      {runId && <RunView runId={runId} graphFor={graphFor} onClose={() => setRunId(null)} />}

      <Card title="Runs" hint="One subject going through the execution's version.">
        <RunsRows rows={d.runs} workflowId={e.workflowId} graph={currentGraph} canWrite={canWrite} onChanged={load} onView={setRunId} />
      </Card>
    </div>
  )
}

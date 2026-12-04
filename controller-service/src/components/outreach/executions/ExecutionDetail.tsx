'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Eye, Repeat2, RefreshCw, X } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { api, Badge, btnGhost, Table, when, type Col } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import { RUN_STATUS_TONE, runPath, type RunListRow } from '../workflows/types'
import { EXEC_API, EXEC_STATUS_LABEL, EXEC_STATUS_TONE, isActiveExec, REPEAT_LABEL, startedToast, type ExecutionDetailData, type ExecutionRow } from './types'

const SKIP_REASON: Record<string, string> = {
  duplicate_or_open: 'Already has an open run of this workflow',
  already_running: 'Already has an open run of this workflow',
  opted_out: 'Opted out or suppressed',
  wrong_audience: "Not this workflow's audience",
  not_test_number: "Not one of the program's test numbers",
  no_contact: 'Contact not found',
  invalid: 'Invalid row',
  not_published: 'Workflow not published',
  unsupported_subject: 'Not a contact this workflow can run for',
  not_active: 'The workflow is paused',
  not_found: 'The workflow was not found',
  no_trigger: 'The published version has no trigger',
  node_missing: 'The start step is not in the published version',
}
export const skipReason = (r: string) => SKIP_REASON[r] ?? r

/** One execution: its progress, its runs (open one for the graph and step log) and Cancel. */
export default function ExecutionDetail({ executionId, onClose, onChanged, onOpen }: { executionId: string; onClose: () => void; onChanged?: () => void; onOpen?: (id: string) => void }) {
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [d, setD] = useState<ExecutionDetailData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const hasData = useRef(false)

  const load = useCallback(async () => {
    const { ok, data } = await api<ExecutionDetailData>(`${EXEC_API}/${executionId}`)
    if (!ok) {
      if (hasData.current) return setStale(true)
      return setError(data.error || 'Could not load the execution')
    }
    hasData.current = true
    setError(null)
    setStale(false)
    setD(data)
  }, [executionId])
  const status = d?.execution.status
  const active = !status || isActiveExec(status)
  useEffect(() => {
    load()
    if (!active) return
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [load, active])
  async function again() {
    setBusy(true)
    const { ok, data } = await api<{ execution: ExecutionRow }>(`${EXEC_API}/${executionId}/again`, { method: 'POST' })
    setBusy(false)
    if (!ok) return toast.error(data.error || 'Could not run it again')
    const t = startedToast(data.execution, 'Execution started')
    toast[t.kind](t.text)
    onOpen?.(data.execution.id)
  }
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
  const open = isActiveExec(e.status)
  const onlyRun = e.mode === 'test' && d.runs.length === 1 ? d.runs[0] : null
  const c = e.counts
  const runCols: Col<RunListRow>[] = [
    { key: 'subject', label: 'Subject', render: r => <Link href={runPath(r.id)} className="text-sm font-medium text-foreground hover:underline">{[r.contact?.name ?? r.subject?.label, r.contact?.phone].filter(Boolean).join(' · ') || r.id.slice(0, 8)}</Link> },
    { key: 'status', label: 'Status', render: r => <Badge tone={RUN_STATUS_TONE[r.status] ?? 'muted'}>{r.status}</Badge> },
    { key: 'started', label: 'Started', render: r => when(r.started_at), sort: r => r.started_at },
    { key: 'outcome', label: 'Outcome', render: r => r.outcome ?? (r.error ? <span className="text-red-600 dark:text-red-400">{r.error}</span> : '-') },
    { key: 'open', label: '', render: r => <IconButton icon={Eye} label="Open run" size="sm" href={runPath(r.id)} /> },
  ]
  const skipped = e.skipped ?? []

  return (
    <div className="space-y-4" data-testid="execution-detail">
      <Card
        title={<Link href={`/workflows/${e.workflowId}`} className="hover:underline">{e.workflowName}</Link>}
        hint={`${e.mode === 'test' ? 'Test' : 'Production'} execution${e.version != null ? ` · v${e.version}` : ''} · started ${when(e.startedAt ?? e.createdAt)}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {e.dry && <Badge tone="muted">Dry run</Badge>}
            <Badge tone={EXEC_STATUS_TONE[e.status]}>{EXEC_STATUS_LABEL[e.status]}</Badge>
            {onlyRun && <Link href={runPath(onlyRun.id)} className={btnGhost}>Open run</Link>}
            {canWrite && onOpen && <IconButton icon={Repeat2} label="Run again" disabled={busy} onClick={again} />}
            <IconButton icon={RefreshCw} label="Refresh execution" onClick={load} />
            {canWrite && open && (confirming ? (
              <button type="button" className={btnGhost} disabled={busy} onClick={cancel}>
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
        {stale && <p className="mt-2 text-xs text-foreground-muted">Could not refresh</p>}
        {e.error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-900/20 dark:text-red-300">{e.error}</p>}
      </Card>

      {(e.skippedCount ?? 0) > 0 && (
        <Card title={`${e.skippedCount} could not start`} hint="These subjects were left out of the execution.">
          <ul className="space-y-1 text-sm text-amber-700 dark:text-amber-300">
            {skipped.map((s, i) => (
              <li key={i}>
                <span className="font-medium">{`Row ${s.row + 1}`}</span>{s.label ? ` · ${s.label}` : ''}{` · ${skipReason(s.reason)}`}
              </li>
            ))}
          </ul>
          {(e.skippedCount ?? 0) > skipped.length && <p className="mt-2 text-xs text-foreground-muted">{`Showing the first ${skipped.length}.`}</p>}
        </Card>
      )}

      <Card title="Runs" hint="One subject going through the execution's version.">
        {d.runsTotal > d.runs.length && (
          <p className="mb-2 text-xs text-foreground-muted">
            {`Showing the newest ${d.runs.length} of ${d.runsTotal} runs. `}
            <Link href={`/workflows?tab=runs&executionId=${e.id}`} className="text-accent-500 hover:underline">See all runs of this execution</Link>
          </p>
        )}
        <Table rows={d.runs} cols={runCols} rowKey={r => r.id} empty="No runs started yet." noun="runs" />
      </Card>
    </div>
  )
}

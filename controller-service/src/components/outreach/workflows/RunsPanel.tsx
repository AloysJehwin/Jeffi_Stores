'use client'

import { useCallback, useEffect, useState } from 'react'
import { Eye, ExternalLink, RefreshCw, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { api, Badge, btnGhost, Table, type Col } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { OPEN_RUN_STATUSES, type WorkflowGraph, type WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { BASE, maskPhone, withPhone } from '@controller/app/(controller)/controller/workflows/shared'
import ApprovalBar from './ApprovalBar'
import { portName } from './graph-utils'
import { useNodeText } from './node-text'
import { useRunText } from '../runs/run-text'
import RunGraph from '../runs/RunGraph'
import { RUN_STATUS_TONE, runPath, WF_API, type RunDetail, type RunListRow } from './types'

export { runHighlights } from './run-highlights'

// Not inside an id (a UUID segment can hold 10+ digits).
const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))

const FILTERS = ['', 'running', 'waiting', 'completed', 'failed', 'cancelled']

/** Run rows: contact (masked), status, where it is, when it started, how it ended, Cancel and a way into the run view. */
export function RunsRows({ rows, workflowId, graph, canWrite, onChanged, onView }: { rows: RunListRow[]; workflowId: string; graph: WorkflowGraph | null; canWrite: boolean; onChanged: () => void; onView?: (runId: string) => void }) {
  const tr = useTranslations('controller.workflows.runs')
  const rt = useRunText()
  const nt = useNodeText()
  const toast = useActionToast()
  const [confirming, setConfirming] = useState<string | null>(null)

  async function cancel(id: string) {
    const { ok, data } = await api(`${WF_API}/runs/${id}`, { method: 'DELETE' })
    setConfirming(null)
    if (!ok) return toast.error(data.error || tr('cancelFailed'))
    toast.success(tr('cancelled'))
    onChanged()
  }

  const labelOf = (id: string | null) => {
    const n = graph?.nodes.find(x => x.id === id)
    return n ? nt.name(n.type, n.label) : id ?? '-'
  }
  const cols: Col<RunListRow>[] = [
    { key: 'subject', label: tr('columns.contact'), render: r => <span>{withPhone(r.contact?.name ?? r.subject?.label, r.contact?.phone) || '-'}</span> },
    { key: 'status', label: tr('columns.status'), render: r => <Badge tone={RUN_STATUS_TONE[r.status] ?? 'muted'}>{rt.status(r.status)}</Badge>, sort: r => r.status },
    { key: 'node', label: tr('columns.nowAt'), render: r => (OPEN_RUN_STATUSES.includes(r.status) ? labelOf(r.current_node_id) : '-') },
    { key: 'started', label: tr('columns.started'), render: r => rt.when(r.started_at), sort: r => r.started_at },
    { key: 'outcome', label: tr('columns.outcome'), wrap: true, render: r => r.outcome ?? (r.error ? <span className="text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{r.error}</span> : '-') },
    {
      key: 'actions',
      label: '',
      render: r => (
        <span className="flex items-center justify-end gap-1">
          <IconButton icon={ExternalLink} label={tr('openRunPage')} href={runPath(r.id)} />
          {onView ? <IconButton icon={Eye} label={tr('viewRun')} onClick={() => onView(r.id)} /> : <IconButton icon={Eye} label={tr('viewRun')} href={`${BASE}/${workflowId}?run=${r.id}`} />}
          {canWrite && OPEN_RUN_STATUSES.includes(r.status) &&
            (confirming === r.id ? (
              <button type="button" className={btnGhost} onClick={() => cancel(r.id)}>
                {tr('confirmCancel')}
              </button>
            ) : (
              <IconButton icon={X} label={tr('cancelRun')} variant="danger" onClick={() => setConfirming(r.id)} />
            ))}
        </span>
      ),
    },
  ]

  return <Table rows={rows} cols={cols} rowKey={r => r.id} empty={tr('empty')} noun={tr('noun')} />
}

/** The workflow's runs: contact (masked), status, where it is, when it started, how it ended, Cancel and a link to the run view. */
export function RunsTable({ workflowId, graph, canWrite, refreshKey = 0 }: { workflowId: string; graph: WorkflowGraph | null; canWrite: boolean; refreshKey?: number }) {
  const tr = useTranslations('controller.workflows.runs')
  const rt = useRunText()
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState<RunListRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { ok, data } = await api<{ runs: RunListRow[] }>(`${WF_API}/${workflowId}/runs${status ? `?status=${status}` : ''}`)
    if (!ok) return setError(data.error || tr('loadFailed'))
    setError(null)
    setRows(data.runs)
  }, [workflowId, status, tr])
  useEffect(() => {
    load()
  }, [load, refreshKey])
  useEffect(() => {
    const t = setInterval(() => {
      if (!document.hidden) load()
    }, 15000)
    return () => clearInterval(t)
  }, [load])

  return (
    <Card
      title={tr('title')}
      hint={tr('listHint')}
      action={
        <div className="flex items-center gap-2">
          <AdminSelect ariaLabel={tr('filterAria')} className="w-36" value={status} onChange={setStatus} options={FILTERS.map(v => ({ value: v, label: v ? rt.statusName(v) : tr('all') }))} />
          <IconButton icon={RefreshCw} label={tr('refresh')} onClick={load} />
        </div>
      }
    >
      {/* A failed reload keeps the rows on screen. */}
      {error && <p className={rows ? 'mb-2 text-xs text-red-600 dark:text-red-400' : 'text-sm text-red-600 dark:text-red-400'}>{error}</p>}
      {!rows ? !error && <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" /> : <RunsRows rows={rows} workflowId={workflowId} graph={graph} canWrite={canWrite} onChanged={load} />}
    </Card>
  )
}

const JSONBox = ({ label, v }: { label: string; v: unknown }) =>
  v == null || (typeof v === 'object' && !Object.keys(v as object).length) ? null : (
    <div>
      <p className="text-[11px] font-medium text-foreground-muted">{label}</p>
      <pre dir="ltr" className="max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{mask(JSON.stringify(v, null, 2))}</pre>
    </div>
  )

const secs = (s: WorkflowStepRow) => (s.finished_at ? Math.max(0, (new Date(s.finished_at).getTime() - new Date(s.started_at).getTime()) / 1000).toFixed(1) : null)
const STEP_TONE: Record<string, 'green' | 'red' | 'amber' | 'blue' | 'muted'> = { ok: 'green', error: 'red', waiting: 'amber', blocked: 'amber', skipped: 'muted' }

/** A run: the graph it ran drawn read-only with its path highlighted, then the step log. */
export function RunView({ runId, graphFor, onClose }: { runId: string; graphFor: (versionId: string) => WorkflowGraph | null; onClose: () => void }) {
  const tr = useTranslations('controller.workflows.runs')
  const tw = useTranslations('controller.workflows')
  const rt = useRunText()
  const nt = useNodeText()
  const [d, setD] = useState<RunDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const graph = d ? graphFor(d.run.version_id) : null
  useEffect(() => {
    let live = true
    api<RunDetail>(`${WF_API}/runs/${runId}`).then(({ ok, data }) => {
      if (!live) return
      if (ok) {
        setD(data)
        setError(null)
      } else setError(data.error || tr('loadOneFailed'))
    })
    return () => {
      live = false
    }
  }, [runId, reload, tr])

  const nodeOf = (id: string) => graph?.nodes.find(x => x.id === id)
  const labelOf = (id: string) => {
    const n = nodeOf(id)
    return n ? nt.name(n.type, n.label) : id
  }
  const took = (s: WorkflowStepRow) => {
    const seconds = secs(s)
    return seconds == null ? tr('stillRunning') : tr('duration.seconds', { seconds })
  }
  const hint = () => {
    if (!d) return undefined
    const { status, outcome, started_at } = d.run
    const values = { status: rt.status(status), when: rt.when(started_at) }
    return outcome ? tr('runHintOutcome', { ...values, outcome }) : tr('runHint', values)
  }

  return (
    <Card title={tr('run')} hint={hint()} action={<span className="flex items-center gap-1"><IconButton icon={ExternalLink} label={tr('openRunPage')} href={runPath(runId)} /><IconButton icon={X} label={tr('closeRun')} onClick={onClose} /></span>}>
      {error && !d ? (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : !d ? (
        <div className="h-48 animate-pulse rounded-lg bg-surface-secondary" />
      ) : (
        <div className="space-y-4">
          <p className="break-words text-xs text-foreground-muted">
            {withPhone(d.subject?.label ?? d.contact?.name ?? d.contact?.business_name, d.contact?.phone) || '-'}
            {d.run.error && <span className="ms-2 text-red-600 dark:text-red-400">{d.run.error}</span>}
          </p>
          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
          <ApprovalBar run={d.run} onDecided={() => setReload(n => n + 1)} />
          {graph && <RunGraph graph={graph} steps={d.steps} run={d.run} className="h-[360px]" viewportKey={`run-panel:${d.run.workflow_id}`} />}
          <ol className="space-y-2" aria-label={tr('stepLog')}>
            {d.steps.length === 0 && <li className="text-sm text-foreground-muted">{tr('noSteps')}</li>}
            {d.steps.map(s => (
              <li key={s.id} className="rounded-lg border border-border-default p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={STEP_TONE[s.status] ?? 'muted'}>{rt.stepStatus(s.status)}</Badge>
                  <span className="min-w-0 break-words font-medium text-foreground">{labelOf(s.node_id)}</span>
                  {s.port && <span className="text-xs text-foreground-muted">→ {portName(nodeOf(s.node_id), s.port, tw)}</span>}
                  <span className="ms-auto text-xs text-foreground-muted">{rt.when(s.started_at)} · {took(s)}</span>
                </div>
                {s.error && <p className="mt-1 break-words text-xs text-red-600 dark:text-red-400">{s.error}</p>}
                {(s.input || s.output) && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-foreground-muted">{tr('inputAndOutput')}</summary>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <JSONBox label={tr('input')} v={s.input} />
                      <JSONBox label={tr('output')} v={s.output} />
                    </div>
                  </details>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  )
}

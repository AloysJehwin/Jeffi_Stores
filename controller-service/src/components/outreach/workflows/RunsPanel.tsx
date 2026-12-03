'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Background, ReactFlow, ReactFlowProvider, type Edge, type Node } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Eye, ExternalLink, RefreshCw, X } from 'lucide-react'
import { api, Badge, btnGhost, Table, when, type Col } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { OPEN_RUN_STATUSES, type WorkflowGraph, type WorkflowStepRow } from '@controller/lib/outreach/workflows/types'
import { BASE, maskPhone } from '@controller/app/(controller)/controller/workflows/shared'
import ApprovalBar from './ApprovalBar'
import { nodeLabel, nodeSummary } from './graph-utils'
import WfNode, { type WfNodeData } from './WfNode'
import { RUN_STATUS_TONE, runPath, WF_API, type RunDetail, type RunListRow } from './types'

const nodeTypes = { wf: WfNode }
// Not inside an id (a UUID segment can hold 10+ digits).
const PHONE_LIKE = /(?<![\w-])\+?\d{10,14}(?![\w-])/g
const mask = (s: string) => s.replace(PHONE_LIKE, m => maskPhone(m))

const FILTERS = [
  { value: '', label: 'All runs' },
  { value: 'running', label: 'Running' },
  { value: 'waiting', label: 'Waiting' },
  { value: 'completed', label: 'Completed' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
]

/** Run rows: contact (masked), status, where it is, when it started, how it ended, Cancel and a way into the run view. */
export function RunsRows({ rows, workflowId, graph, canWrite, onChanged, onView }: { rows: RunListRow[]; workflowId: string; graph: WorkflowGraph | null; canWrite: boolean; onChanged: () => void; onView?: (runId: string) => void }) {
  const toast = useActionToast()
  const [confirming, setConfirming] = useState<string | null>(null)

  async function cancel(id: string) {
    const { ok, data } = await api(`${WF_API}/runs/${id}`, { method: 'DELETE' })
    setConfirming(null)
    if (!ok) return toast.error(data.error || 'Could not cancel the run')
    toast.success('Run cancelled')
    onChanged()
  }

  const labelOf = (id: string | null) => {
    const n = graph?.nodes.find(x => x.id === id)
    return n ? nodeLabel(n) : id ?? '-'
  }
  const cols: Col<RunListRow>[] = [
    { key: 'subject', label: 'Contact', render: r => <span>{[r.contact?.name ?? r.subject?.label, r.contact?.phone].filter(Boolean).join(' · ') || '-'}</span> },
    { key: 'status', label: 'Status', render: r => <Badge tone={RUN_STATUS_TONE[r.status] ?? 'muted'}>{r.status}</Badge>, sort: r => r.status },
    { key: 'node', label: 'Now at', render: r => (OPEN_RUN_STATUSES.includes(r.status) ? labelOf(r.current_node_id) : '-') },
    { key: 'started', label: 'Started', render: r => when(r.started_at), sort: r => r.started_at },
    { key: 'outcome', label: 'Outcome', render: r => r.outcome ?? (r.error ? <span className="text-red-600 dark:text-red-400">{r.error}</span> : '-') },
    {
      key: 'actions',
      label: '',
      render: r => (
        <span className="flex items-center justify-end gap-1">
          <IconButton icon={ExternalLink} label="Open run page" size="sm" href={runPath(r.id)} />
          {onView ? <IconButton icon={Eye} label="View run" size="sm" onClick={() => onView(r.id)} /> : <IconButton icon={Eye} label="View run" size="sm" href={`${BASE}/${workflowId}?run=${r.id}`} />}
          {canWrite && OPEN_RUN_STATUSES.includes(r.status) &&
            (confirming === r.id ? (
              <button type="button" className={`${btnGhost} !h-7 text-xs`} onClick={() => cancel(r.id)}>
                Confirm cancel
              </button>
            ) : (
              <IconButton icon={X} label="Cancel run" size="sm" variant="danger" onClick={() => setConfirming(r.id)} />
            ))}
        </span>
      ),
    },
  ]

  return <Table rows={rows} cols={cols} rowKey={r => r.id} empty="No runs yet." noun="runs" />
}

/** The workflow's runs: contact (masked), status, where it is, when it started, how it ended, Cancel and a link to the run view. */
export function RunsTable({ workflowId, graph, canWrite, refreshKey = 0 }: { workflowId: string; graph: WorkflowGraph | null; canWrite: boolean; refreshKey?: number }) {
  const [status, setStatus] = useState('')
  const [rows, setRows] = useState<RunListRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { ok, data } = await api<{ runs: RunListRow[] }>(`${WF_API}/${workflowId}/runs${status ? `?status=${status}` : ''}`)
    if (!ok) return setError(data.error || 'Could not load the runs')
    setError(null)
    setRows(data.runs)
  }, [workflowId, status])
  useEffect(() => {
    load()
  }, [load, refreshKey])
  useEffect(() => {
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [load])

  return (
    <Card
      title="Runs"
      hint="One contact going through one version."
      action={
        <div className="flex items-center gap-2">
          <AdminSelect ariaLabel="Filter runs" className="w-36" value={status} onChange={setStatus} options={FILTERS} />
          <IconButton icon={RefreshCw} label="Refresh runs" onClick={load} />
        </div>
      }
    >
      {error ? <p className="text-sm text-red-600 dark:text-red-400">{error}</p> : !rows ? <div className="h-24 animate-pulse rounded-lg bg-surface-secondary" /> : <RunsRows rows={rows} workflowId={workflowId} graph={graph} canWrite={canWrite} onChanged={load} />}
    </Card>
  )
}

const JSONBox = ({ label, v }: { label: string; v: unknown }) =>
  v == null || (typeof v === 'object' && !Object.keys(v as object).length) ? null : (
    <div>
      <p className="text-[11px] font-medium text-foreground-muted">{label}</p>
      <pre className="max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{mask(JSON.stringify(v, null, 2))}</pre>
    </div>
  )

const secs = (s: WorkflowStepRow) => (s.finished_at ? `${Math.max(0, (new Date(s.finished_at).getTime() - new Date(s.started_at).getTime()) / 1000).toFixed(1)}s` : 'running')
const STEP_TONE: Record<string, 'green' | 'red' | 'amber' | 'blue' | 'muted'> = { ok: 'green', error: 'red', waiting: 'amber', blocked: 'amber', skipped: 'muted' }

/** Which nodes and edges a run touched, from its step log. */
export function runHighlights(graph: WorkflowGraph, steps: Pick<WorkflowStepRow, 'node_id' | 'port' | 'status'>[], current: string | null) {
  const visited = new Set(steps.map(s => s.node_id))
  const failed = new Set(steps.filter(s => s.status === 'error').map(s => s.node_id))
  const taken = new Set(graph.edges.filter(e => steps.some(s => s.node_id === e.from && s.port === e.fromPort) && visited.has(e.to)).map(e => e.id))
  return { visited, failed, taken, current }
}

/** A run: the graph it ran drawn read-only with its path highlighted, then the step log. */
export function RunView({ runId, graphFor, onClose }: { runId: string; graphFor: (versionId: string) => WorkflowGraph | null; onClose: () => void }) {
  const [d, setD] = useState<RunDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const graph = d ? graphFor(d.run.version_id) : null
  useEffect(() => {
    let live = true
    api<RunDetail>(`${WF_API}/runs/${runId}`).then(({ ok, data }) => {
      if (!live) return
      if (ok) setD(data)
      else setError(data.error || 'Could not load the run')
    })
    return () => {
      live = false
    }
  }, [runId, reload])

  const view = useMemo(() => {
    if (!d || !graph) return null
    const open = OPEN_RUN_STATUSES.includes(d.run.status)
    const h = runHighlights(graph, d.steps, open ? d.run.current_node_id : null)
    const nodes: Node[] = graph.nodes.map(n => ({
      id: n.id,
      type: 'wf',
      position: n.position,
      draggable: false,
      data: { node: n, summary: nodeSummary(n), state: h.failed.has(n.id) ? 'failed' : h.current === n.id ? 'current' : h.visited.has(n.id) ? 'visited' : undefined } satisfies WfNodeData,
    }))
    const edges: Edge[] = graph.edges.map(e => ({
      id: e.id, source: e.from, sourceHandle: e.fromPort, target: e.to, targetHandle: 'in',
      style: h.taken.has(e.id) ? { stroke: '#22c55e', strokeWidth: 2.5 } : { opacity: 0.35 },
      animated: h.taken.has(e.id),
    }))
    return { nodes, edges }
  }, [d, graph])

  const labelOf = (id: string) => {
    const n = graph?.nodes.find(x => x.id === id)
    return n ? nodeLabel(n) : id
  }

  return (
    <Card title="Run" hint={d ? `${d.run.status}${d.run.outcome ? ` · ${d.run.outcome}` : ''} · started ${when(d.run.started_at)}` : undefined} action={<span className="flex items-center gap-1"><IconButton icon={ExternalLink} label="Open run page" href={runPath(runId)} /><IconButton icon={X} label="Close run" onClick={onClose} /></span>}>
      {error ? (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : !d ? (
        <div className="h-48 animate-pulse rounded-lg bg-surface-secondary" />
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-foreground-muted">
            {[d.subject?.label ?? d.contact?.name ?? d.contact?.business_name, d.contact?.phone ? maskPhone(d.contact.phone) : null].filter(Boolean).join(' · ') || '-'}
            {d.run.error && <span className="ml-2 text-red-600 dark:text-red-400">{d.run.error}</span>}
          </p>
          <ApprovalBar run={d.run} onDecided={() => setReload(n => n + 1)} />
          {view && (
            <div className="h-[360px] rounded-lg border border-border-default" data-testid="run-graph">
              <ReactFlowProvider>
                <ReactFlow nodes={view.nodes} edges={view.edges} nodeTypes={nodeTypes} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} fitView proOptions={{ hideAttribution: true }}>
                  <Background gap={16} />
                </ReactFlow>
              </ReactFlowProvider>
            </div>
          )}
          <ol className="space-y-2" aria-label="Step log">
            {d.steps.length === 0 && <li className="text-sm text-foreground-muted">No steps yet.</li>}
            {d.steps.map(s => (
              <li key={s.id} className="rounded-lg border border-border-default p-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge tone={STEP_TONE[s.status] ?? 'muted'}>{s.status}</Badge>
                  <span className="font-medium text-foreground">{labelOf(s.node_id)}</span>
                  {s.port && <span className="text-xs text-foreground-muted">→ {s.port}</span>}
                  <span className="ml-auto text-xs text-foreground-muted">{when(s.started_at)} · {secs(s)}</span>
                </div>
                {s.error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{s.error}</p>}
                {(s.input || s.output) && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-foreground-muted">Input and output</summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <JSONBox label="Input" v={s.input} />
                      <JSONBox label="Output" v={s.output} />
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

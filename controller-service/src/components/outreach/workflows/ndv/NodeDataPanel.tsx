'use client'

import { useState, type ReactNode } from 'react'
import { btnGhost } from '@/components/admin/kit/core'
import type { NodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import DataTree from './DataTree'
import JsonView from './JsonView'
import RunPicker from './RunPicker'
import SchemaView from './SchemaView'
import TableView, { tableRowsOf } from './TableView'
import { bytesOf, schemaRows, SHOW_OVER_BYTES, specRows, type Sample, type SampleStep } from './data'

type Pane = 'input' | 'output'
type View = 'schema' | 'json' | 'table'

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s)
const noQuery = (u: string) => u.split('?')[0]

/** The failed request from a step's log lines: method, URL without its query, status and a short body. Headers are never shown. */
function requestOf(step: SampleStep): { method: string; url: string; status: number | null; body: string } | null {
  const line = [...(step.http ?? [])].reverse().find(l => l.data?.url)
  if (!line) return null
  const d = line.data
  const body = d.response?.body ?? d.error
  return { method: String(d.method ?? ''), url: noQuery(String(d.url)), status: typeof d.status === 'number' ? d.status : null, body: body == null ? '' : clip(typeof body === 'string' ? body : JSON.stringify(body), 500) }
}

function ErrorView({ nodeId, step }: { nodeId: string; step: SampleStep }) {
  const out = (step.output ?? {}) as Record<string, unknown>
  const code = typeof out.error === 'string' ? out.error : step.error
  const req = requestOf(step)
  const copy = () => void navigator.clipboard?.writeText(JSON.stringify({ node: nodeId, status: step.status, error: step.error, code, request: req, output: step.output }, null, 2))
  return (
    <div className="space-y-1.5 rounded-lg border border-red-300 bg-red-50 p-2 text-xs dark:border-red-900 dark:bg-red-950/30" role="alert" data-testid="ndv-error">
      <p className="font-medium text-red-700 dark:text-red-400">{code ?? 'The step failed'}</p>
      {step.error && step.error !== code && <p className="text-foreground-secondary">{step.error}</p>}
      {req && (
        <dl className="space-y-0.5 font-mono text-[11px] text-foreground-secondary" data-testid="ndv-error-request">
          <div>{req.method} {req.url}{req.status != null ? ` → ${req.status}` : ''}</div>
          {req.body && <div className="whitespace-pre-wrap break-all">{req.body}</div>}
        </dl>
      )}
      <button type="button" className={`${btnGhost} !h-7 text-xs`} onClick={copy}>
        Copy as JSON
      </button>
    </div>
  )
}

function Shown({ value, root, prefix, view, onPick }: { value: unknown; root: string; prefix?: (string | number)[]; view: View; onPick: (root: string, segments: (string | number)[]) => void }) {
  const [forced, setForced] = useState(false)
  const bytes = bytesOf(value)
  const truncated = !!value && typeof value === 'object' && (value as { truncated?: unknown }).truncated === true && typeof (value as { bytes?: unknown }).bytes === 'number'
  if ((bytes > SHOW_OVER_BYTES || truncated) && !forced) {
    const size = truncated ? (value as { bytes: number }).bytes : bytes
    return (
      <p className="text-[11px] text-foreground-muted">
        Large output ({Math.round(size / 1024)} KB){' '}
        {!truncated && (
          <button type="button" className="underline" onClick={() => setForced(true)}>
            show
          </button>
        )}
      </p>
    )
  }
  if (view === 'json') return <JsonView value={value} root={root} prefix={prefix} onPick={onPick} />
  const rows = view === 'table' ? tableRowsOf(value) : null
  if (rows) return <TableView rows={rows} />
  return <SchemaView rows={schemaRows(value)} root={root} prefix={prefix} onPick={onPick} empty="The step gave no output." />
}

/**
 * The node details view: what the node received (Input), what it produced (Output) and, in the Inspector, its settings
 * below. Data comes from a picked run; a node that has not run still lists the fields its manifest declares.
 */
export default function NodeDataPanel({ nodeId, spec, nodeIds, nodeTypes, workflowId, sample, loading, error, runId, onRunChange, actions, onPick }: {
  nodeId: string
  spec: NodeSpec
  nodeIds: string[]
  nodeTypes?: Record<string, string>
  workflowId?: string
  sample: Sample | null
  loading?: boolean
  error?: string | null
  runId: string | null
  onRunChange: (runId: string | null) => void
  /** Beside the title: WP3.2's "Test step". */
  actions?: ReactNode
  onPick: (root: string, segments: (string | number)[]) => void
}) {
  const [pane, setPane] = useState<Pane>('output')
  const [view, setView] = useState<View>('schema')
  const steps = (sample?.steps ?? []).filter(s => s.node_id === nodeId)
  const step = steps[steps.length - 1]
  const out = step ? step.output : sample?.context?.nodes?.[nodeId]
  const failed = !!step && (step.status === 'error' || !!step.error)
  const tableOk = pane === 'output' && !!tableRowsOf(out)
  const tabs: [Pane, string][] = [['input', 'Input'], ['output', 'Output']]
  const views: [View, string][] = [['schema', 'Schema'], ['json', 'JSON'], ...(tableOk ? ([['table', 'Table']] as [View, string][]) : [])]
  const shown: View = view === 'table' && !tableOk ? 'schema' : view
  return (
    <div className="space-y-2 rounded-lg border border-border-default p-2" data-testid="node-data-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="tablist" aria-label="Data" className="flex gap-1">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={pane === k} className={`rounded px-2 py-0.5 text-xs ${pane === k ? 'bg-surface-secondary font-semibold text-foreground' : 'text-foreground-muted hover:text-foreground'}`} onClick={() => setPane(k)}>
              {label}
            </button>
          ))}
        </div>
        {actions}
      </div>
      {workflowId && <RunPicker workflowId={workflowId} runId={runId} onChange={onRunChange} />}
      <div role="group" aria-label="View" className="flex gap-1">
        {views.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={shown === k} className={`rounded border px-1.5 py-0.5 text-[11px] ${shown === k ? 'border-foreground text-foreground' : 'border-border-default text-foreground-muted'}`} onClick={() => setView(k)}>
            {label}
          </button>
        ))}
      </div>
      {loading && <p className="text-[11px] text-foreground-muted">Reading the run…</p>}
      {error && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{error}</p>}
      {pane === 'input' ? (
        <DataTree sample={sample} selfId={nodeId} nodeIds={nodeIds} nodeTypes={nodeTypes} view={shown === 'json' ? 'json' : 'schema'} onPick={onPick} />
      ) : (
        <div className="space-y-1.5" data-testid="ndv-output">
          {step && (
            <p className="text-[11px] text-foreground-muted">
              {step.status}{step.port ? ` · exit ${step.port}` : ''}{steps.length > 1 ? ` · attempt ${step.attempt} of ${steps.length}` : ''}
            </p>
          )}
          {failed && step && <ErrorView nodeId={nodeId} step={step} />}
          {out !== undefined && out !== null ? (
            <Shown value={out} root="nodes" prefix={[nodeId]} view={shown} onPick={onPick} />
          ) : (
            <>
              <p className="text-[11px] text-foreground-muted">{sample?.run ? 'This node has no output in the run.' : 'Not run yet. Its type gives these fields:'}</p>
              <SchemaView rows={specRows(spec)} root="nodes" prefix={[nodeId]} onPick={onPick} empty="This node type does not list its output fields." />
            </>
          )}
        </div>
      )}
    </div>
  )
}

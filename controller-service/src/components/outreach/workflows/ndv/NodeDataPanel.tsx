'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { btnGhost } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { NODE_MANIFEST, type NodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { portName } from '../graph-utils'
import { useNodeText } from '../node-text'
import DataTree from './DataTree'
import { enumText } from './enum-text'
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
  const t = useTranslations('controller.workflows')
  const out = (step.output ?? {}) as Record<string, unknown>
  const code = typeof out.error === 'string' ? out.error : step.error
  const req = requestOf(step)
  const copy = () => void navigator.clipboard?.writeText(JSON.stringify({ node: nodeId, status: step.status, error: step.error, code, request: req, output: step.output }, null, 2))
  return (
    <div className="space-y-1.5 break-words rounded-lg border border-red-300 bg-red-50 p-2 text-xs dark:border-red-900 dark:bg-red-950/30" role="alert" data-testid="ndv-error">
      <p className="font-medium text-red-700 dark:text-red-400">{code ?? t('ndv.stepFailed')}</p>
      {step.error && step.error !== code && <p className="text-foreground-secondary">{step.error}</p>}
      {req && (
        <dl className="space-y-0.5 font-mono text-[11px] text-foreground-secondary" data-testid="ndv-error-request">
          <div className="break-all">{req.method} {req.url}{req.status != null ? ` → ${req.status}` : ''}</div>
          {req.body && <div className="whitespace-pre-wrap break-all">{req.body}</div>}
        </dl>
      )}
      <button type="button" className={btnGhost} onClick={copy}>
        {t('ndv.copyAsJson')}
      </button>
    </div>
  )
}

function Shown({ value, root, prefix, view, onPick }: { value: unknown; root: string; prefix?: (string | number)[]; view: View; onPick: (root: string, segments: (string | number)[]) => void }) {
  const t = useTranslations('controller.workflows')
  const [forced, setForced] = useState(false)
  const bytes = bytesOf(value)
  const truncated = !!value && typeof value === 'object' && (value as { truncated?: unknown }).truncated === true && typeof (value as { bytes?: unknown }).bytes === 'number'
  if ((bytes > SHOW_OVER_BYTES || truncated) && !forced) {
    const size = truncated ? (value as { bytes: number }).bytes : bytes
    return (
      <p className="text-[11px] text-foreground-muted">
        {t('ndv.largeOutput', { size: Math.round(size / 1024) })}{' '}
        {!truncated && (
          <button type="button" className="underline" onClick={() => setForced(true)}>
            {t('ndv.show')}
          </button>
        )}
      </p>
    )
  }
  if (view === 'json') return <JsonView value={value} root={root} prefix={prefix} onPick={onPick} />
  const rows = view === 'table' ? tableRowsOf(value) : null
  if (rows) return <TableView rows={rows} />
  return <SchemaView rows={schemaRows(value)} root={root} prefix={prefix} onPick={onPick} empty={t('ndv.noOutput')} />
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
  const t = useTranslations('controller.workflows')
  const text = useNodeText()
  const nodeType = nodeTypes?.[nodeId] ?? Object.keys(NODE_MANIFEST).find(type => NODE_MANIFEST[type] === spec)
  const [pane, setPane] = useState<Pane>('output')
  const [view, setView] = useState<View>('schema')
  const steps = (sample?.steps ?? []).filter(s => s.node_id === nodeId)
  const step = steps[steps.length - 1]
  const out = step ? step.output : sample?.context?.nodes?.[nodeId]
  const failed = !!step && (step.status === 'error' || !!step.error)
  const tableOk = pane === 'output' && !!tableRowsOf(out)
  const tabs: [Pane, string][] = [['input', t('ndv.input')], ['output', t('ndv.output')]]
  const views: [View, string][] = [['schema', t('ndv.schema')], ['json', 'JSON'], ...(tableOk ? ([['table', t('ndv.table')]] as [View, string][]) : [])]
  const shown: View = view === 'table' && !tableOk ? 'schema' : view
  return (
    <div className="space-y-2 rounded-lg border border-border-default p-2" data-testid="node-data-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl ariaLabel={t('ndv.data')} value={pane} onChange={setPane} options={tabs.map(([k, label]) => ({ value: k, label }))} />
        {actions && <div className="min-w-0 max-w-full">{actions}</div>}
      </div>
      {workflowId && <RunPicker workflowId={workflowId} runId={runId} onChange={onRunChange} />}
      <SegmentedControl ariaLabel={t('ndv.view')} value={shown} onChange={setView} options={views.map(([k, label]) => ({ value: k, label }))} />
      {loading && <p className="text-[11px] text-foreground-muted">{t('ndv.readingRun')}</p>}
      {error && <p role="alert" className="break-words text-[11px] text-red-600 dark:text-red-400">{error}</p>}
      {pane === 'input' ? (
        <DataTree sample={sample} selfId={nodeId} nodeIds={nodeIds} nodeTypes={nodeTypes} view={shown === 'json' ? 'json' : 'schema'} onPick={onPick} />
      ) : (
        <div className="space-y-1.5" data-testid="ndv-output">
          {step && (
            <p className="break-words text-[11px] text-foreground-muted">
              {enumText(t, 'ndv.stepStatus', step.status)}{step.port ? ` · ${t('ndv.stepPort', { port: typeof spec.ports === 'function' ? step.port : portName(undefined, step.port, t) })}` : ''}{steps.length > 1 ? ` · ${t('ndv.stepAttempt', { attempt: step.attempt, total: steps.length })}` : ''}
            </p>
          )}
          {failed && step && <ErrorView nodeId={nodeId} step={step} />}
          {out !== undefined && out !== null ? (
            <Shown value={out} root="nodes" prefix={[nodeId]} view={shown} onPick={onPick} />
          ) : (
            <>
              <p className="text-[11px] text-foreground-muted">{sample?.run ? t('ndv.nodeNoOutput') : t('ndv.notRunFields')}</p>
              <SchemaView rows={specRows(spec, nodeType ? o => text.outputHelp(nodeType, o) : undefined)} root="nodes" prefix={[nodeId]} onPick={onPick} empty={t('ndv.noOutputFields')} />
            </>
          )}
        </div>
      )}
    </div>
  )
}

'use client'

import { Clock, Pin, TriangleAlert } from 'lucide-react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { nodePorts, nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { CATEGORY_ICON, CATEGORY_STYLE, isTrigger, nodeLabel } from './graph-utils'
import type { NodeRun } from './canvas/RunOverlay'

export interface WfNodeData extends Record<string, unknown> {
  node: WorkflowNode
  invalid?: boolean
  /** Run view: how the run treated this node. */
  state?: 'visited' | 'current' | 'failed'
  summary?: string
  /** Validation issue messages (WP3.3 badges). */
  errors?: string[]
  warnings?: string[]
  /** The node or something before it changed since its pinned output or the run on screen. */
  stale?: boolean
  /** Run overlay: what the picked run did here. */
  run?: NodeRun
  /** Run page: the open run is at this node. */
  live?: boolean
  /** Run page: the run never reached this node. */
  dim?: boolean
}

const RUN_RING: Record<string, string> = { ok: 'ring-2 ring-green-500', error: 'ring-2 ring-red-500', waiting: 'ring-2 ring-amber-500', blocked: 'ring-2 ring-amber-500', skipped: 'ring-1 ring-slate-400' }
const runText = (r: NodeRun) =>
  r.status === 'waiting' || r.status === 'blocked' ? r.status : `${r.status}${r.attempts > 1 ? ` · ${r.attempts} tries` : ''} · ${r.ms == null ? 'running' : r.ms < 1000 ? `${r.ms} ms` : `${(r.ms / 1000).toFixed(1)} s`}`

const STATE_RING: Record<string, string> = {
  visited: 'ring-2 ring-green-500',
  current: 'ring-2 ring-blue-500',
  failed: 'ring-2 ring-red-500',
}

/** A node card: category icon and colour, label, one line of config, a target handle and a labelled source handle per port. */
export default function WfNode({ data, selected }: NodeProps) {
  const d = data as WfNodeData
  const n = d.node
  const spec = nodeSpec(n.type)
  const category = spec?.category ?? 'logic'
  const Icon = CATEGORY_ICON[category]
  const ports = nodePorts(n)
  const ring = d.run ? RUN_RING[d.run.status] ?? '' : d.state ? STATE_RING[d.state] : d.invalid ? 'ring-2 ring-red-500' : selected ? 'ring-2 ring-accent-500' : ''
  return (
    <div
      data-testid={`wf-node-${n.id}`}
      data-invalid={d.invalid ? 'true' : undefined}
      className={`${n.disabled || d.dim ? 'opacity-50 ' : ''}relative w-[224px] rounded-lg border border-border-default border-l-4 bg-surface-elevated text-foreground shadow-sm ${CATEGORY_STYLE[category].stripe} ${ring}`}
    >
      {d.live && (
        <span data-testid={`wf-live-${n.id}`} title="The run is here" className="absolute -right-1 -top-1 flex h-3 w-3">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-500" />
        </span>
      )}
      {!isTrigger(n) && <Handle type="target" position={Position.Left} id="in" className="!h-2.5 !w-2.5 !border-2 !border-border-default !bg-surface" />}
      <div className="flex items-start gap-2 px-3 py-2">
        <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[category].tile}`}>
          <Icon size={14} aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold" title={nodeLabel(n)}>{nodeLabel(n)}</p>
          <p className="truncate text-[11px] text-foreground-muted" title={d.summary || spec?.label || n.type}>{d.summary || spec?.label || n.type}</p>
          {!spec && <p className="text-[11px] text-red-600 dark:text-red-400">Unknown node type</p>}
          {d.run && <p data-testid={`wf-run-${n.id}`} className="truncate text-[10px] font-medium" title={d.run.error ?? runText(d.run)}>{runText(d.run)}</p>}
          {(n.disabled || n.pinned || d.stale || d.errors?.length || d.warnings?.length || n.settings?.retry || n.settings?.timeoutSeconds) && (
            <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-foreground-muted">
              {n.disabled && <span className="rounded bg-surface-secondary px-1 font-medium">Off</span>}
              {n.pinned && <span title="Pinned output"><Pin size={11} aria-hidden /></span>}
              {d.stale && <span data-testid={`wf-stale-${n.id}`} title="Changed since this output was taken: the output shown or pinned here is from before the edit" className="rounded bg-amber-500/20 px-1 font-medium text-amber-700 dark:text-amber-400">Stale</span>}
              {!!d.errors?.length && <span data-testid={`wf-errors-${n.id}`} title={d.errors.join('\n')} className="flex items-center gap-0.5 text-red-600 dark:text-red-400"><TriangleAlert size={11} aria-hidden />{d.errors.length}</span>}
              {!d.errors?.length && !!d.warnings?.length && <span data-testid={`wf-warnings-${n.id}`} title={d.warnings.join('\n')} className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400"><TriangleAlert size={11} aria-hidden />{d.warnings.length}</span>}
              {n.settings?.retry && <span title={`Retries up to ${n.settings.retry.maxAttempts - 1} times`}>↻</span>}
              {n.settings?.timeoutSeconds ? <span title={`Time limit ${n.settings.timeoutSeconds} seconds`}><Clock size={11} aria-hidden /></span> : null}
            </div>
          )}
        </div>
      </div>
      {ports.length > 0 && (
        <ul className="border-t border-border-default py-1">
          {ports.map(p => (
            <li key={p} className="relative flex h-5 items-center justify-end pr-3 text-[10px] text-foreground-muted">
              {p}
              <Handle type="source" position={Position.Right} id={p} className="!h-2.5 !w-2.5 !border-2 !border-border-default !bg-accent-500" />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

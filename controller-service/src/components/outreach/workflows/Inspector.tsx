'use client'

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Trash2 } from 'lucide-react'
import { Badge, btnGhost } from '@/components/admin/kit/core'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { nodeSpec, OWNER_TRIGGER_EVENTS, STORE_TRIGGER_EVENTS, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { isEventTrigger } from '@controller/lib/outreach/workflows/library/hooks'
import { workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import type { NodeRetry, NodeSettings, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { CATEGORY_LABEL, inputPaths, isTrigger } from './graph-utils'
import TriggerListen from './TriggerListen'
import NodeDataPanel from './ndv/NodeDataPanel'
import { fallbackInput, NdvContext, scopeOfSample, tokenFor, type NdvCtx, type NdvTarget } from './ndv/data'
import { useSample } from './ndv/useSample'
import ParamField from './params/ParamField'
import { EventInputsNote } from './params/InputsSchemaField'
import type { Options } from './types'

export { SearchPicker } from './params/SearchPicker'

const EMPTY_GRAPH: WorkflowGraph = { nodes: [], edges: [] }
const STORE_EVENTS = STORE_TRIGGER_EVENTS.map(({ value, label }) => ({ value, label: `Store: ${label}` }))
const PLATFORM_EVENTS = OWNER_TRIGGER_EVENTS.map(({ value, label }) => ({ value, label: `Platform: ${label}` }))

/**
 * What a node shows: the fields as the manifest has them, each only when its showIf holds. A store event trigger offers
 * every event (store ones and platform ones, labelled so) and shows the days only for an event that uses them.
 */
export function visibleFields(node: WorkflowNode, fields: readonly FieldSpec[]): readonly FieldSpec[] {
  const cfg = node.config ?? {}
  const shown = fields.filter(f => {
    if (!f.showIf) return true
    const v = cfg[f.showIf.key] ?? fields.find(x => x.key === f.showIf!.key)?.default
    return f.showIf.in.includes(v)
  })
  if (!isEventTrigger(node.type)) return shown
  const picked = OWNER_TRIGGER_EVENTS.find(e => e.value === cfg.event)
  return shown.flatMap((f): FieldSpec[] => {
    if (f.key === 'event') return [{ ...f, options: [...STORE_EVENTS, ...PLATFORM_EVENTS] }]
    if (f.key === 'days') return picked?.days ? [{ ...f, help: `${picked.daysHelp}. Default ${picked.days}.` }] : []
    return [f]
  })
}

/** What the Inspector changes on a node; null or false removes a settings, disabled or pinned key. */
export interface NodePatch {
  label?: string
  config?: Record<string, unknown>
  settings?: NodeSettings | null
  disabled?: boolean | null
  pinned?: null
}

const DEFAULT_RETRY: NodeRetry = { maxAttempts: 3, delaySeconds: 60, backoff: 'fixed' }
const clamp = (v: string, min: number, max: number, dflt: number) => (v.trim() === '' || Number.isNaN(Number(v)) ? dflt : Math.min(max, Math.max(min, Math.round(Number(v)))))

function NodeSettingsSection({ node, disabled, onChange }: { node: WorkflowNode; disabled?: boolean; onChange: (patch: NodePatch) => void }) {
  const [open, setOpen] = useState(!!(node.settings || node.disabled || node.pinned))
  const [showPin, setShowPin] = useState(false)
  const retry = node.settings?.retry
  const setSettings = (next: NodeSettings) => onChange({ settings: Object.keys(next).length ? next : null })
  const setRetry = (r: NodeRetry | undefined) => {
    const { retry: _drop, ...rest } = node.settings ?? {}
    setSettings(r ? { ...rest, retry: r } : rest)
  }
  const setTimeoutS = (v: string) => {
    const { timeoutSeconds: _drop, ...rest } = node.settings ?? {}
    setSettings(v.trim() === '' ? rest : { ...rest, timeoutSeconds: clamp(v, 1, 600, 1) })
  }
  return (
    <div className="space-y-3 border-t border-border-default pt-3" data-testid="node-settings">
      <button type="button" className={btnGhost} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />} Settings
      </button>
      {open && (
        <div className="space-y-4 text-xs text-foreground-muted">
          <div className="space-y-2">
            <Toggle label="Retry on error" checked={!!retry} disabled={disabled} onChange={on => setRetry(on ? DEFAULT_RETRY : undefined)} />
            <p className="text-[11px]">Runs the node again when it takes its error exit. Never repeats a message whose delivery is unknown.</p>
            {retry && (
              <div className="space-y-2">
                <label className="block space-y-1">
                  Tries in all
                  <NumberInput aria-label="Tries in all" min={2} max={10} disabled={disabled} value={retry.maxAttempts} onChange={e => setRetry({ ...retry, maxAttempts: clamp(e.target.value, 2, 10, 3) })} />
                </label>
                <label className="block space-y-1">
                  Wait between (seconds)
                  <NumberInput aria-label="Wait between (seconds)" min={1} max={86400} disabled={disabled} value={retry.delaySeconds} onChange={e => setRetry({ ...retry, delaySeconds: clamp(e.target.value, 1, 86400, 60) })} />
                </label>
                <label className="block space-y-1">
                  Backoff
                  <AdminSelect ariaLabel="Backoff" disabled={disabled} value={retry.backoff} onChange={v => setRetry({ ...retry, backoff: v === 'exponential' ? 'exponential' : 'fixed' })} options={[{ value: 'fixed', label: 'Fixed' }, { value: 'exponential', label: 'Doubles each time' }]} />
                </label>
              </div>
            )}
          </div>
          <label className="block space-y-1">
            Time limit (seconds)
            <NumberInput aria-label="Time limit (seconds)" min={1} max={600} disabled={disabled} placeholder="None" value={node.settings?.timeoutSeconds ?? ''} onChange={e => setTimeoutS(e.target.value)} />
            <span className="block text-[11px]">The node takes its error exit (or fails the run) when it runs longer.</span>
          </label>
          <div className="space-y-1">
            <Toggle label="Turn this node off" checked={!!node.disabled} disabled={disabled} onChange={on => onChange({ disabled: on ? true : null })} />
            <p className="text-[11px]">Runs skip it and carry on by its first exit.</p>
          </div>
          {node.pinned && (
            <div className="space-y-1" data-testid="node-pinned">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">Pinned output · exit {node.pinned.port}</span>
                {!disabled && (
                  <button type="button" className={btnGhost} onClick={() => onChange({ pinned: null })}>
                    Unpin
                  </button>
                )}
              </div>
              <button type="button" className={btnGhost} aria-expanded={showPin} onClick={() => setShowPin(v => !v)}>
                {showPin ? 'Hide output' : 'Show output'}
              </button>
              {showPin && <pre className="max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{JSON.stringify(node.pinned.output, null, 2)}</pre>}
              <p className="text-[11px]">Test runs use this output instead of running the node.</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** The right-hand form for the selected node: its label, a control per manifest field, and Delete. */
export default function Inspector({ node, nodeIds, options, graph = EMPTY_GRAPH, disabled, onChange, onDelete, workflowId, runId, onRunChange, ndvActions, nodeTypes }: {
  workflowId?: string
  /** The run the data panel and the live previews read; null is the latest test run. Kept in the Inspector when onRunChange is absent. */
  runId?: string | null
  onRunChange?: (runId: string | null) => void
  /** Beside the data panel's title (the "Test step" button). */
  ndvActions?: (node: WorkflowNode, runId: string | null) => ReactNode
  /** Node id to node type, so a node that has not run still offers its manifest's output fields. */
  nodeTypes?: Record<string, string>
  node: WorkflowNode
  nodeIds: string[]
  options: Options
  /** The draft graph: the input picker and "Fill from inputs" read it. */
  graph?: WorkflowGraph
  disabled?: boolean
  onChange: (patch: NodePatch) => void
  onDelete: () => void
}) {
  const spec = nodeSpec(node.type)
  const [ownRun, setOwnRun] = useState<string | null>(null)
  const pickedRun = onRunChange ? (runId ?? null) : ownRun
  const pickRun = onRunChange ?? setOwnRun
  const { sample, loading, error } = useSample(workflowId, pickedRun)
  const target = useRef<NdvTarget | null>(null)
  const ndv = useMemo<NdvCtx>(() => {
    const nodeKeys: Record<string, string[]> = {}
    for (const id of nodeIds) {
      const out = sample?.context?.nodes?.[id]
      const t = nodeTypes?.[id] ?? sample?.steps.find(s => s.node_id === id)?.node_type
      if (out && typeof out === 'object' && !Array.isArray(out)) nodeKeys[id] = Object.keys(out)
      else nodeKeys[id] = (t ? nodeSpec(t)?.outputs : undefined)?.map(o => o.key) ?? []
    }
    return { scope: scopeOfSample(sample, graph.nodes.length ? fallbackInput(graph) : undefined), target, nodeKeys }
  }, [sample, nodeIds, nodeTypes, graph])
  const paths = useMemo(() => inputPaths(graph, node.id), [graph, node.id])
  const declared = useMemo(() => workflowInputs(graph), [graph])
  if (!spec) return <p className="text-sm text-red-600 dark:text-red-400">Unknown node type {node.type}. Delete it.</p>
  const setField = (key: string, v: unknown) => onChange({ config: { ...node.config, [key]: v } })
  const pick = (root: string, segments: (string | number)[]) => {
    const t = target.current
    if (t) t.insert(tokenFor(root, segments, t.expression))
  }
  return (
    <NdvContext.Provider value={ndv}>
    <div className="space-y-4" data-testid="inspector">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{spec.label}</p>
          <p className="mt-0.5 text-xs text-foreground-muted">{CATEGORY_LABEL[spec.category]} · <span className="font-mono">{node.id}</span></p>
        </div>
        {!disabled && <IconButton icon={Trash2} label="Delete node" variant="danger" onClick={onDelete} />}
      </div>
      <p className="text-xs text-foreground-muted">{spec.description}</p>
      {spec.outputs && (
        <details className="text-xs text-foreground-muted">
          <summary className="cursor-pointer select-none">What later steps can use</summary>
          <dl className="mt-1.5 space-y-1">
            {spec.outputs.map(o => (
              <div key={o.key}>
                <dt className="break-all font-mono text-foreground">{`{{nodes.${node.id}.${o.key}}}`}</dt>
                <dd>{o.help}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <NodeDataPanel nodeId={node.id} spec={spec} nodeIds={nodeIds} nodeTypes={nodeTypes} workflowId={workflowId} sample={sample} loading={loading} error={error} runId={pickedRun} onRunChange={pickRun} actions={ndvActions?.(node, pickedRun)} onPick={pick} />
      <label className="block space-y-1 text-xs text-foreground-muted">
        Name on the canvas
        <TextInput aria-label="Node name" disabled={disabled} placeholder={spec.label} value={node.label ?? ''} onChange={e => onChange({ label: e.target.value })} />
      </label>
      {visibleFields(node, spec.fields).map(f => (
        <div key={f.key} className="space-y-1 text-xs text-foreground-muted">
          <div className="flex flex-wrap items-center gap-1.5">
            <span>{f.label}</span>
            {f.required && <Badge tone="blue">Required</Badge>}
          </div>
          <ParamField spec={f} value={node.config?.[f.key]} onChange={v => setField(f.key, v)} options={options} disabled={disabled} config={node.config} graph={graph} nodeId={node.id} paths={paths} inputs={declared} onPatchConfig={p => onChange({ config: { ...node.config, ...p } })} />
          {f.help && f.kind !== 'args' && <p className="text-[11px]">{f.help}</p>}
        </div>
      ))}
      {isEventTrigger(node.type) && <EventInputsNote graph={graph} />}
      {isTrigger(node) && <TriggerListen workflowId={workflowId} nodeType={node.type} disabled={disabled} />}
      {!isTrigger(node) && <NodeSettingsSection node={node} disabled={disabled} onChange={onChange} />}
    </div>
    </NdvContext.Provider>
  )
}

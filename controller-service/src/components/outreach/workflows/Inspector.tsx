'use client'

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Boxes, ChevronDown, ChevronRight, Maximize2, Sparkles, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Badge, btnGhost } from '@/components/admin/kit/core'
import { NumberInput, TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import Toggle from '@/components/ui/Toggle'
import { fieldVisible, nodeSpec, OWNER_TRIGGER_EVENTS, STORE_TRIGGER_EVENTS, visibleFields as manifestVisibleFields, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { isEventTrigger } from '@controller/lib/outreach/workflows/library/hooks'
import { workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import type { RunData } from '@controller/lib/outreach/workflows/items/types'
import type { NodeGroup, NodeRetry, NodeSettings, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { groupStyle } from './canvas/group-colors'
import { attachedTo, fillDefaults, inputPaths, isTrigger, parentOf, portName, slotsOf, subNodeTitle, type PathWords } from './graph-utils'
import { groupFields } from './inspector-groups'
import { ItemsProvider } from './items/context'
import { IT } from './items/text'
import { textKey, useNodeText, type NodeText } from './node-text'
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
export function visibleFields(node: WorkflowNode, fields: readonly FieldSpec[], opts: { asTool?: boolean } = {}): readonly FieldSpec[] {
  const cfg = node.config ?? {}
  // showIf and displayOptions (resource, operation, any field); a key n8n repeats per resource shows once; tool fields only under an agent.
  const keys = new Set<string>()
  const all = fields.filter(f => {
    if (keys.has(f.key) || (f.toolOnly && !opts.asTool) || !fieldVisible(f, cfg, fields)) return false
    keys.add(f.key)
    return true
  })
  // What the node does comes first: its resource, then its operation.
  const shown = [...all.filter(f => f.key === 'resource'), ...all.filter(f => f.key === 'operation'), ...all.filter(f => f.key !== 'resource' && f.key !== 'operation')]
  if (!isEventTrigger(node.type)) return shown
  const picked = OWNER_TRIGGER_EVENTS.find(e => e.value === cfg.event)
  return shown.flatMap((f): FieldSpec[] => {
    if (f.key === 'event') return [{ ...f, options: [...STORE_EVENTS, ...PLATFORM_EVENTS] }]
    if (f.key === 'days') return picked?.days ? [{ ...f, help: `${picked.daysHelp}. Default ${picked.days}.` }] : []
    return [f]
  })
}

type Tw = ReturnType<typeof useTranslations<'controller.workflows'>>

/** An event's name with its "Store: " or "Platform: " mark; null for a value that is no event. */
function eventName(type: string, value: string, words: NodeText, tw: Tw): string | null {
  const store = STORE_TRIGGER_EVENTS.find(e => e.value === value)
  const found = store ?? OWNER_TRIGGER_EVENTS.find(e => e.value === value)
  if (!found) return null
  const event = words.optionLabel(type, { key: 'event' }, found)
  return store ? tw('inspector.storeEvent', { event }) : tw('inspector.platformEvent', { event })
}

// A field's label, help and option names in the viewer's language.
// i18n-keys: controller.workflows.inspector.eventDays.*
export function localField(node: WorkflowNode, f: FieldSpec, words: NodeText, tw: Tw): FieldSpec {
  const event = isEventTrigger(node.type) && f.key === 'days' ? OWNER_TRIGGER_EVENTS.find(e => e.value === node.config?.event) : undefined
  const daysKey = event?.days ? `inspector.eventDays.${textKey(event.value)}` : ''
  const help = event?.days && tw.has(daysKey) ? tw(daysKey, { days: event.days }) : words.fieldHelp(node.type, f)
  const options = f.options?.map(o => ({
    ...o,
    label: (isEventTrigger(node.type) && f.key === 'event' && eventName(node.type, o.value, words, tw)) || words.optionLabel(node.type, f, o),
  }))
  return { ...f, label: words.fieldLabel(node.type, f), ...(help ? { help } : {}), ...(options ? { options } : {}) }
}

/** The input picker's names for earlier steps, in the viewer's language. */
export function usePathWords(): PathWords {
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  return useMemo<PathWords>(() => ({
    previousStep: key => tw('inspector.paths.previousStep', { key }),
    output: name => tw('inspector.paths.output', { node: name }),
    runValue: tw('inspector.paths.runValue'),
    runId: tw('inspector.paths.runId'),
    nodeName: n => words.name(n.type, n.label),
    lead: field => tw('inspector.paths.lead', { field }),
    leadFlag: flag => tw('inspector.paths.leadFlag', { flag }),
  }), [tw, words])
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
  const tw = useTranslations('controller.workflows')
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
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />} {tw('inspector.settings.title')}
      </button>
      {open && (
        <div className="space-y-4 text-xs text-foreground-muted">
          <div className="space-y-2">
            <Toggle label={tw('inspector.settings.retry')} checked={!!retry} disabled={disabled} onChange={on => setRetry(on ? DEFAULT_RETRY : undefined)} />
            <p className="text-[11px]">{tw('inspector.settings.retryHelp')}</p>
            {retry && (
              <div className="space-y-2">
                <label className="block space-y-1">
                  <span className="block">{tw('inspector.settings.tries')}</span>
                  <NumberInput aria-label={tw('inspector.settings.tries')} min={2} max={10} disabled={disabled} value={retry.maxAttempts} onChange={e => setRetry({ ...retry, maxAttempts: clamp(e.target.value, 2, 10, 3) })} />
                </label>
                <label className="block space-y-1">
                  <span className="block">{tw('inspector.settings.delay')}</span>
                  <NumberInput aria-label={tw('inspector.settings.delay')} min={1} max={86400} disabled={disabled} value={retry.delaySeconds} onChange={e => setRetry({ ...retry, delaySeconds: clamp(e.target.value, 1, 86400, 60) })} />
                </label>
                <label className="block space-y-1">
                  <span className="block">{tw('inspector.settings.backoff')}</span>
                  <AdminSelect ariaLabel={tw('inspector.settings.backoff')} disabled={disabled} value={retry.backoff} onChange={v => setRetry({ ...retry, backoff: v === 'exponential' ? 'exponential' : 'fixed' })} options={[{ value: 'fixed', label: tw('inspector.settings.backoffFixed') }, { value: 'exponential', label: tw('inspector.settings.backoffDouble') }]} />
                </label>
              </div>
            )}
          </div>
          <label className="block space-y-1">
            <span className="block">{tw('inspector.settings.timeLimit')}</span>
            <NumberInput aria-label={tw('inspector.settings.timeLimit')} min={1} max={600} disabled={disabled} placeholder={tw('inspector.settings.timeLimitNone')} value={node.settings?.timeoutSeconds ?? ''} onChange={e => setTimeoutS(e.target.value)} />
            <span className="block text-[11px]">{tw('inspector.settings.timeLimitHelp')}</span>
          </label>
          <div className="space-y-1">
            <Toggle label={tw('inspector.settings.disable')} checked={!!node.disabled} disabled={disabled} onChange={on => onChange({ disabled: on ? true : null })} />
            <p className="text-[11px]">{tw('inspector.settings.disableHelp')}</p>
          </div>
          {node.pinned && (
            <div className="space-y-1" data-testid="node-pinned">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 break-words font-medium text-foreground">{tw('inspector.settings.pinnedExit', { port: portName(node, node.pinned.port, tw) })}</span>
                {!disabled && (
                  <button type="button" className={btnGhost} onClick={() => onChange({ pinned: null })}>
                    {tw('inspector.settings.unpin')}
                  </button>
                )}
              </div>
              <button type="button" className={btnGhost} aria-expanded={showPin} onClick={() => setShowPin(v => !v)}>
                {showPin ? tw('inspector.settings.hideOutput') : tw('inspector.settings.showOutput')}
              </button>
              {showPin && <pre dir="ltr" className="max-h-48 overflow-auto rounded bg-surface-secondary p-2 text-[11px] text-foreground">{JSON.stringify(node.pinned.output, null, 2)}</pre>}
              <p className="text-[11px]">{tw('inspector.settings.pinnedHelp')}</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// i18n-keys: controller.workflows.canvas.slot.*
/** What hangs under a node with slots, or what a sub-node hangs under; each is a button that picks that node. */
function AttachedSummary({ node, graph, onSelect }: { node: WorkflowNode; graph: WorkflowGraph; onSelect?: (id: string) => void }) {
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const slots = slotsOf(node.type)
  const parent = parentOf(graph, node.id)
  const sub = !!nodeSpec(node.type)?.subNode || !!parent
  if (!slots.length && !sub) return null
  const link = (n: WorkflowNode) => (
    <button key={n.id} type="button" className="min-w-0 max-w-full break-words rounded border border-border-default bg-surface px-1.5 py-0.5 text-start text-foreground hover:bg-surface-secondary" onClick={() => onSelect?.(n.id)}>
      {subNodeTitle(n, words)}
    </button>
  )
  return (
    <div className="space-y-1.5 border-t border-border-default pt-3 text-xs text-foreground-muted" data-testid="attached">
      {sub && (
        <>
          <p className="font-medium text-foreground">{tw('inspector.attached.parent')}</p>
          {parent ? <div className="flex flex-wrap gap-1">{link(parent)}</div> : <p>{tw('inspector.attached.detached')}</p>}
        </>
      )}
      {slots.length > 0 && <p className="font-medium text-foreground">{tw('inspector.attached.title')}</p>}
      {slots.map(([kind]) => {
        const list = attachedTo(graph, node.id, kind)
        return (
          <div key={kind} className="flex flex-wrap items-center gap-1">
            <span className="w-16 shrink-0 break-words">{tw(`canvas.slot.${kind}`)}</span>
            {list.length ? list.map(link) : <span>{tw('inspector.attached.none')}</span>}
          </div>
        )
      })}
    </div>
  )
}
/** The right-hand form for the selected node: its label, a control per manifest field, and Delete. */
export default function Inspector({ node, nodeIds, options, graph = EMPTY_GRAPH, disabled, onChange, onDelete, workflowId, runId, onRunChange, ndvActions, nodeTypes, onSelectNode, onAskAi, builder, onSelectBuilder, onLeaveBuilder, itemsRun }: {
  workflowId?: string
  /** An items workflow: parameters take '=' expressions with a live result, and the full-screen node view replaces the legacy data panel. */
  itemsRun?: { runData: RunData | null; onOpen: () => void }
  /** Opens the Ask AI panel scoped to this node. */
  onAskAi?: () => void
  /** The run the data panel and the live previews read; null is the latest test run. Kept in the Inspector when onRunChange is absent. */
  runId?: string | null
  onRunChange?: (runId: string | null) => void
  /** Beside the data panel's title (the "Test step" button). */
  ndvActions?: (node: WorkflowNode, runId: string | null) => ReactNode
  /** Node id to node type, so a node that has not run still offers its manifest's output fields. */
  nodeTypes?: Record<string, string>
  /** Picks another node on the canvas (the Attached summary's buttons). */
  onSelectNode?: (id: string) => void
  node: WorkflowNode
  nodeIds: string[]
  options: Options
  /** The draft graph: the input picker and "Fill from inputs" read it. */
  graph?: WorkflowGraph
  disabled?: boolean
  onChange: (patch: NodePatch) => void
  onDelete: () => void
  /** The builder the node is in, picking it, and taking the node out (with what is attached to it). */
  builder?: NodeGroup
  onSelectBuilder?: () => void
  onLeaveBuilder?: () => void
}) {
  const spec = nodeSpec(node.type)
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const [ownRun, setOwnRun] = useState<string | null>(null)
  const pickedRun = onRunChange ? (runId ?? null) : ownRun
  const pickRun = onRunChange ?? setOwnRun
  const { sample, loading, error } = useSample(itemsRun ? undefined : workflowId, pickedRun)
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
  const pathWords = usePathWords()
  const paths = useMemo(() => inputPaths(graph, node.id, pathWords), [graph, node.id, pathWords])
  const declared = useMemo(() => workflowInputs(graph), [graph])
  if (!spec) return <p className="text-sm text-red-600 dark:text-red-400">{tw('inspector.unknownType', { type: node.type })}</p>
  // i18n-keys: controller.workflows.inspector.group.*
  const sectionTitle = (id: string) => (tw.has(`inspector.group.${id}`) ? tw(`inspector.group.${id}`) : id)
  const asTool = graph.edges.some(e => e.from === node.id && e.kind === 'tool')
  // Under an agent a field can be left to the model, except in a catalog tool, which the agent calls with its own arguments.
  const modelFills = asTool && !spec.builtinTool
  const setField = (key: string, v: unknown) => {
    const next = { ...node.config, [key]: v }
    const dependents = spec.fields.filter(f => f.dependsOn?.includes(key)).map(f => f.key)
    if (key !== 'resource' && key !== 'operation' && !dependents.length) return onChange({ config: next })
    // A new resource or operation starts the form over (what it hides goes, the new first choices fill in); what reads this field starts over too.
    if (key === 'resource') next.operation = ''
    for (const d of dependents) delete next[d]
    const filled = fillDefaults(node.type, next)
    const shown = new Set(manifestVisibleFields(spec, filled).map(f => f.key))
    for (const f of spec.fields) if (!shown.has(f.key) && !f.toolOnly) delete filled[f.key]
    onChange({ config: filled })
  }
  const pick = (root: string, segments: (string | number)[]) => {
    const t = target.current
    if (t) t.insert(tokenFor(root, segments, t.expression))
  }
  const body = (
    <div className="space-y-4 break-words" data-testid="inspector">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-foreground" title={words.title(node)}>{words.title(node)}</p>
          <p className="mt-0.5 truncate text-xs text-foreground-muted" title={node.id}>{tw(`categories.${spec.category}`)} · <span className="font-mono">{node.id}</span></p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!disabled && onAskAi && <IconButton icon={Sparkles} label={tw('assistant.askAboutNode')} tooltipPosition="left" onClick={onAskAi} />}
          {!disabled && <IconButton icon={Trash2} label={tw('inspector.deleteNode')} tooltipPosition="left" variant="danger" onClick={onDelete} />}
        </div>
      </div>
      <p className="text-xs text-foreground-muted">{words.description(node.type)}</p>
      {builder && (
        <div className={`flex items-center gap-2 rounded-lg border border-dashed px-2.5 py-1.5 text-xs text-foreground-muted ${groupStyle(builder).border}`} data-testid="inspector-builder">
          <button type="button" className={`flex min-w-0 flex-1 items-center gap-2 rounded text-start hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${groupStyle(builder).text}`} onClick={onSelectBuilder}>
            <Boxes size={13} className="shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{tw('inspector.builder.in', { name: builder.label?.trim() || tw('canvas.builder.untitled') })}</span>
          </button>
          {!disabled && !spec.subNode && onLeaveBuilder && (
            <button type="button" className={btnGhost} onClick={onLeaveBuilder}>
              {tw('inspector.builder.leave')}
            </button>
          )}
        </div>
      )}
      {spec.outputs && (
        <details className="text-xs text-foreground-muted">
          <summary className="cursor-pointer select-none">{tw('inspector.outputsTitle')}</summary>
          <dl className="mt-1.5 space-y-1">
            {spec.outputs.map(o => (
              <div key={o.key}>
                <dt className="break-all font-mono text-foreground">{`{{nodes.${node.id}.${o.key}}}`}</dt>
                <dd>{words.outputHelp(node.type, o)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {itemsRun && !spec.subNode && (
        <button type="button" className={btnGhost} onClick={itemsRun.onOpen}>
          <Maximize2 size={14} aria-hidden /> {IT.openNode}
        </button>
      )}
      {!itemsRun && !spec.subNode && <NodeDataPanel nodeId={node.id} spec={spec} nodeIds={nodeIds} nodeTypes={nodeTypes} workflowId={workflowId} sample={sample} loading={loading} error={error} runId={pickedRun} onRunChange={pickRun} actions={ndvActions?.(node, pickedRun)} onPick={pick} />}
      <label className="block space-y-1 text-xs text-foreground-muted">
        <span className="block">{tw('inspector.nameOnCanvas')}</span>
        <TextInput aria-label={tw('inspector.nameAria')} disabled={disabled} placeholder={words.label(node.type)} value={node.label ?? ''} onChange={e => onChange({ label: e.target.value })} />
      </label>
      {modelFills && <p className="rounded-lg border border-dashed border-border-default px-2.5 py-1.5 text-[11px] text-foreground-muted" data-testid="tool-note">{tw('inspector.tool.note')}</p>}
      {groupFields(node.type, visibleFields(node, spec.fields, { asTool }).map(field => localField(node, field, words, tw))).map(section => (
        <section key={section.id} className={section.id ? 'space-y-3 border-t border-border-default pt-3' : 'space-y-4'} aria-label={section.id ? sectionTitle(section.id) : undefined} data-testid={section.id ? `inspector-group-${section.id}` : undefined}>
          {section.id && <h4 className="text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">{sectionTitle(section.id)}</h4>}
          {section.fields.map(f => (
            <div key={f.key} className="space-y-1 text-xs text-foreground-muted">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="min-w-0 truncate" title={f.label}>{f.label}</span>
                {f.required && <Badge tone="blue">{tw('inspector.required')}</Badge>}
              </div>
              <ParamField spec={f} value={node.config?.[f.key]} onChange={v => setField(f.key, v)} options={options} disabled={disabled} config={node.config} graph={graph} nodeId={node.id} paths={paths} inputs={declared} onPatchConfig={p => onChange({ config: { ...node.config, ...p } })} fromAI={modelFills} />
              {f.help && f.kind !== 'args' && f.kind !== 'notice' && <p className="text-[11px]">{f.help}</p>}
            </div>
          ))}
        </section>
      ))}
      {isEventTrigger(node.type) && <EventInputsNote graph={graph} />}
      {isTrigger(node) && <TriggerListen workflowId={workflowId} nodeType={node.type} disabled={disabled} />}
      <AttachedSummary node={node} graph={graph} onSelect={onSelectNode} />
      {!isTrigger(node) && !spec.subNode && <NodeSettingsSection node={node} disabled={disabled} onChange={onChange} />}
    </div>
  )
  return (
    <NdvContext.Provider value={ndv}>
      {itemsRun ? <ItemsProvider workflowId={workflowId ?? ''} graph={graph} nodeId={node.id} runData={itemsRun.runData}>{body}</ItemsProvider> : body}
    </NdvContext.Provider>
  )
}

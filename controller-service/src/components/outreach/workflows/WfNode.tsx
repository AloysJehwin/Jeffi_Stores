'use client'

import { useEffect, useState } from 'react'
import { Bot, Braces, BrainCircuit, Check, Clock, Database, Mic, Pin, Plus, TriangleAlert, Volume2, Wrench, X } from 'lucide-react'
import { Handle, Position, useUpdateNodeInternals, type NodeProps } from '@xyflow/react'
import { useTranslations } from 'next-intl'
import { nodePorts, nodeSpec, type SubNodeKind } from '@controller/lib/outreach/workflows/node-manifest'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { attachKinds, CATEGORY_STYLE, isTrigger, portName, slotsOf, SLOT_PREFIX, SUB_PREFIX, subNodeTitle } from './graph-utils'
import { foldPorts, PORT_ROWS } from './canvas/layout'
import { iconFor } from './node-icons'
import { useNodeText, type NodeText } from './node-text'
import type { NodeRun } from './canvas/RunOverlay'
import { multiInputs, type NodeBadge } from './items/run-model'
import { IT } from './items/text'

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
  /** Exits with a connection: shown first on a card with many. */
  wired?: string[]
  /** The kind this node hangs under a parent as; it then shows as a small card. */
  under?: SubNodeKind
  /** How many sub-nodes hang under this node, by kind: a full slot has no "+". */
  attached?: Partial<Record<SubNodeKind, number>>
  /** Items engine: how the node's last editor run went (a check or error badge, its item count, how many runs). */
  itemsRun?: NodeBadge
  /** Items engine: the node has pinned output (graph.pinData). */
  itemsPinned?: boolean
  /** The "+" under a connector: opens the node search for what can go there. Absent where the graph cannot be edited. */
  onAddSub?: (parentId: string, kind: SubNodeKind) => void
}

const RUN_RING: Record<string, string> = { ok: 'ring-2 ring-green-500', error: 'ring-2 ring-red-500', waiting: 'ring-2 ring-amber-500', blocked: 'ring-2 ring-amber-500', skipped: 'ring-1 ring-border-secondary' }
// i18n-keys: controller.workflows.canvas.slot.*
// Literal class strings so Tailwind sees them.
const SUB_STRIPE = { agent: 'border-t-fuchsia-500', tool: 'border-t-sky-500', stt: 'border-t-teal-500', tts: 'border-t-orange-500', model: 'border-t-violet-500', memory: 'border-t-amber-500', output: 'border-t-emerald-500' }
const SUB_ICON = { agent: Bot, tool: Wrench, stt: Mic, tts: Volume2, model: BrainCircuit, memory: Database, output: Braces }
type Tw = ReturnType<typeof useTranslations<'controller.workflows'>>

// i18n-keys: controller.workflows.canvas.runStatus.*
function runText(r: NodeRun, tw: Tw) {
  const status = tw.has(`canvas.runStatus.${r.status}`) ? tw(`canvas.runStatus.${r.status}`) : r.status
  if (r.status === 'waiting' || r.status === 'blocked') return status
  const time = r.ms == null ? tw('canvas.node.running') : r.ms < 1000 ? tw('canvas.node.ms', { ms: r.ms }) : tw('canvas.node.seconds', { seconds: (r.ms / 1000).toFixed(1) })
  return r.attempts > 1 ? tw('canvas.node.statusTriesTime', { status, attempts: r.attempts, time }) : tw('canvas.node.statusTime', { status, time })
}

// nodeSummary (lib) writes English: its fixed words are translated here, anything else is the node's own data.
// i18n-keys: controller.workflows.canvas.summary.*
const SUMMARY_KEYS: Record<string, string> = {
  'Pick a list': 'pickList', 'Pick an event': 'pickEvent', 'Pick a template': 'pickTemplate', 'Pick an SMS': 'pickSms',
  'Write a message': 'writeMessage', 'Pick an agent': 'pickAgent', 'Agent selected': 'agentSelected', 'Pick a value': 'pickValue',
  'Pick a tool': 'pickTool', 'Add columns': 'addColumns', 'Pick agents': 'pickAgents', 'Workflow selected': 'workflowSelected',
  'Pick a workflow': 'pickWorkflow', 'Pick a date': 'pickDate', 'Pick what to check': 'pickCheck', 'Name the event': 'nameEvent',
  'Add values': 'addValues', 'Write a rubric': 'writeRubric', 'Ask a question': 'askQuestion', 'First unreviewed product': 'firstProduct',
  'This run’s order': 'runOrder', Refused: 'refused', Confirmed: 'confirmed', 'Name the task': 'nameTask',
  "Call the run's phone": 'callRunPhone', 'Providers setting': 'fromSettings',
}

function summaryText(n: WorkflowNode, summary: string, tw: Tw, words: NodeText) {
  if (Object.values(n.config ?? {}).includes(summary)) return summary
  if (Object.hasOwn(SUMMARY_KEYS, summary)) return tw(`canvas.summary.${SUMMARY_KEYS[summary]}`)
  if (n.type !== 'trigger.event' || typeof n.config?.event !== 'string') return summary
  return words.optionLabel(n.type, { key: 'event' }, { value: n.config.event, label: summary })
}

const ITEMS_RING: Record<string, string> = { success: 'ring-2 ring-green-500', error: 'ring-2 ring-red-500', waiting: 'ring-2 ring-amber-500' }

const STATE_RING: Record<string, string> = {
  visited: 'ring-2 ring-green-500',
  current: 'ring-2 ring-blue-500',
  failed: 'ring-2 ring-red-500',
}

/** A node card: category icon and colour, label, one line of config, a target handle and a labelled source handle per port. */
export default function WfNode({ data, selected }: NodeProps) {
  const d = data as WfNodeData
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const n = d.node
  const spec = nodeSpec(n.type)
  const category = spec?.category ?? 'logic'
  const Icon = iconFor(spec)
  const ports = nodePorts(n)
  const inputs = multiInputs(n)
  const slots = slotsOf(n.type)
  // A node under a parent is a small card, whatever it is: a chat model, a tool, or an app action hung under an agent as its tool.
  const sub = d.under ?? (spec?.subNode && ports.length === 0 ? spec.subNode : undefined)
  const attachable = attachKinds(n)
  const ring = d.run ? RUN_RING[d.run.status] ?? '' : d.itemsRun ? ITEMS_RING[d.itemsRun.status] ?? '' : d.state ? STATE_RING[d.state] : d.invalid ? 'ring-2 ring-red-500' : selected ? 'ring-2 ring-accent-500' : ''
  const name = sub ? subNodeTitle(n, words) : words.title(n)
  const subtitle = d.summary ? summaryText(n, d.summary, tw, words) : words.label(n.type)
  if (sub) {
    const SubIcon = SUB_ICON[sub]
    const hint = spec?.builtinTool ?? subtitle
    return (
      <div
        data-testid={`wf-node-${n.id}`}
        data-sub={sub}
        data-invalid={d.invalid ? 'true' : undefined}
        className={`${n.disabled ? 'opacity-50 ' : ''}relative w-[168px] rounded-md border border-dashed border-border-default border-t-2 bg-surface-elevated text-foreground shadow-sm ${SUB_STRIPE[sub]} ${d.invalid ? 'ring-2 ring-red-500' : selected ? 'ring-2 ring-accent-500' : ''}`}
      >
        <Handle type="source" position={Position.Top} id={`${SUB_PREFIX}${sub}`} className="!h-2.5 !w-2.5 !rounded-sm !border-2 !border-border-default !bg-fuchsia-500" />
        <div className="flex items-center gap-1.5 px-2 py-1.5">
          <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[category].tile}`}>
            <SubIcon size={12} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p dir="auto" className="truncate text-xs font-semibold" title={name}>{name}</p>
            <p dir="auto" className="truncate text-[10px] text-foreground-muted" title={hint}>{hint}</p>
          </div>
          {!!d.errors?.length && <span data-testid={`wf-errors-${n.id}`} title={d.errors.join('\n')} className="flex items-center gap-0.5 text-[10px] text-red-600 dark:text-red-400"><TriangleAlert size={11} aria-hidden />{d.errors.length}</span>}
        </div>
        {/* An AI Agent takes tools: its slot must be drawn, or the tool edges have nowhere to land. */}
        {slots.length > 0 && <SlotRow id={n.id} slots={slots} tw={tw} attached={d.attached} onAdd={d.onAddSub && (kind => d.onAddSub?.(n.id, kind))} />}
      </div>
    )
  }
  return (
    <div
      data-testid={`wf-node-${n.id}`}
      data-invalid={d.invalid ? 'true' : undefined}
      className={`${n.disabled || d.dim ? 'opacity-50 ' : ''}group relative w-[224px] rounded-lg border border-border-default border-s-4 bg-surface-elevated text-foreground shadow-sm ${CATEGORY_STYLE[category].stripe} ${ring}`}
    >
      {/* A node that can hang under a parent (an app action as an agent's tool) has its connector on top, shown on hover. */}
      {attachable.map((kind, i) => (
        <Handle key={kind} type="source" position={Position.Top} id={`${SUB_PREFIX}${kind}`} style={{ left: `${((i + 1) * 100) / (attachable.length + 1)}%` }} className="!h-2.5 !w-2.5 !rounded-sm !border-2 !border-border-default !bg-fuchsia-500 !opacity-0 transition-opacity group-hover:!opacity-100" />
      ))}
      {d.live && (
        <span data-testid={`wf-live-${n.id}`} title={tw('canvas.node.runHere')} className="absolute -end-1 -top-1 flex h-3 w-3">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-500" />
        </span>
      )}
      {!isTrigger(n) && !inputs && <Handle type="target" position={Position.Left} id="in" className="!h-2.5 !w-2.5 !border-2 !border-border-default !bg-surface" />}
      {d.itemsRun && (d.itemsRun.status === 'success' || d.itemsRun.status === 'error') && (
        <span data-testid={`wf-items-badge-${n.id}`} title={d.itemsRun.status === 'error' ? d.itemsRun.error ?? IT.ranFailed : IT.ranOk} className={`absolute -end-2 -top-2 z-10 flex h-4 w-4 items-center justify-center rounded-full text-white ${d.itemsRun.status === 'error' ? 'bg-red-500' : 'bg-green-500'}`}>
          {d.itemsRun.status === 'error' ? <X size={10} aria-hidden /> : <Check size={10} aria-hidden />}
        </span>
      )}
      <div className="flex items-start gap-2 px-3 py-2">
        <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded ${CATEGORY_STYLE[category].tile}`}>
          <Icon size={14} aria-hidden />
        </span>
        <div className="min-w-0">
          <p dir="auto" className="truncate text-xs font-semibold" title={name}>{name}</p>
          <p dir="auto" className="truncate text-[11px] text-foreground-muted" title={subtitle}>{subtitle}</p>
          {!spec && <p className="text-[11px] text-red-600 dark:text-red-400">{tw('canvas.node.unknownType')}</p>}
          {d.itemsRun && !d.run && (
            <p data-testid={`wf-items-run-${n.id}`} className={`truncate text-[10px] font-medium ${d.itemsRun.status === 'error' ? 'text-red-600 dark:text-red-400' : 'text-foreground-secondary'}`}>
              {[d.itemsRun.runs > 1 ? IT.runs(d.itemsRun.runs) : '', d.itemsRun.status === 'error' ? IT.ranFailed : IT.items(d.itemsRun.items)].filter(Boolean).join(' · ')}
            </p>
          )}
          {n.settings?.notes && <p dir="auto" className="truncate text-[10px] italic text-foreground-muted" title={n.settings.notes}>{n.settings.notes}</p>}
          {d.run && <p data-testid={`wf-run-${n.id}`} className="truncate text-[10px] font-medium" title={d.run.error ?? runText(d.run, tw)}>{runText(d.run, tw)}</p>}
          {(n.disabled || n.pinned || d.itemsPinned || d.stale || d.errors?.length || d.warnings?.length || n.settings?.retry || n.settings?.timeoutSeconds) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-foreground-muted">
              {n.disabled && <span className="rounded bg-surface-secondary px-1 font-medium">{tw('canvas.node.off')}</span>}
              {(n.pinned || d.itemsPinned) && <span title={d.itemsPinned ? IT.hasPin : tw('canvas.node.pinned')}><Pin size={11} aria-hidden /></span>}
              {d.stale && <span data-testid={`wf-stale-${n.id}`} title={tw('canvas.node.staleTitle')} className="rounded bg-amber-500/20 px-1 font-medium text-amber-700 dark:text-amber-400">{tw('canvas.node.stale')}</span>}
              {!!d.errors?.length && <span data-testid={`wf-errors-${n.id}`} title={d.errors.join('\n')} className="flex items-center gap-0.5 text-red-600 dark:text-red-400"><TriangleAlert size={11} aria-hidden />{d.errors.length}</span>}
              {!d.errors?.length && !!d.warnings?.length && <span data-testid={`wf-warnings-${n.id}`} title={d.warnings.join('\n')} className="flex items-center gap-0.5 text-amber-600 dark:text-amber-400"><TriangleAlert size={11} aria-hidden />{d.warnings.length}</span>}
              {n.settings?.retry && <span title={tw('canvas.node.retries', { count: n.settings.retry.maxAttempts - 1 })}>↻</span>}
              {n.settings?.timeoutSeconds ? <span title={tw('canvas.node.timeLimit', { seconds: n.settings.timeoutSeconds })}><Clock size={11} aria-hidden /></span> : null}
            </div>
          )}
        </div>
      </div>
      {inputs && (
        <ul className="border-t border-border-default py-1" data-testid={`wf-inputs-${n.id}`}>
          {inputs.map(id => (
            <li key={id} className="relative flex h-5 items-center ps-3 pe-3 text-[10px] text-foreground-muted">
              <Handle type="target" position={Position.Left} id={id} className="!h-2.5 !w-2.5 !border-2 !border-border-default !bg-surface" />
              <span className="truncate">{IT.inputSlot(id)}</span>
            </li>
          ))}
        </ul>
      )}
      {ports.length > PORT_ROWS ? (
        <FoldedPorts node={n} ports={ports} wired={d.wired} tw={tw} />
      ) : ports.length > 0 && (
        <ul className="border-t border-border-default py-1">
          {ports.map(p => <PortRow key={p} node={n} port={p} tw={tw} />)}
        </ul>
      )}
      {slots.length > 0 && <SlotRow id={n.id} slots={slots} tw={tw} attached={d.attached} onAdd={d.onAddSub && (kind => d.onAddSub?.(n.id, kind))} />}
    </div>
  )
}

const PORT_DOT = '!h-2.5 !w-2.5 !border-2 !border-border-default !bg-accent-500'
// The error exit of a node set to "continue (using error output)".
const PORT_ERR = '!h-2.5 !w-2.5 !border-2 !border-border-default !bg-red-500'

function PortRow({ node, port, tw }: { node: WorkflowNode; port: string; tw: Tw }) {
  return (
    <li className="relative flex h-5 items-center justify-end ps-3 pe-3 text-[10px] text-foreground-muted">
      <span className={`truncate ${port === 'error' ? 'text-red-600 dark:text-red-400' : ''}`} title={portName(node, port, tw)}>{portName(node, port, tw)}</span>
      <Handle type="source" position={Position.Right} id={port} className={port === 'error' ? PORT_ERR : PORT_DOT} />
    </li>
  )
}

/** Many exits still make one normal card: the folded ones keep their edges on a shared row, and open to be connected. */
function FoldedPorts({ node, ports, wired, tw }: { node: WorkflowNode; ports: string[]; wired?: string[]; tw: Tw }) {
  const [open, setOpen] = useState(false)
  const { shown, folded } = foldPorts(ports, wired)
  const rows = open ? ports : shown
  const layout = `${rows.join()}|${open ? '' : folded.join()}`
  // Handles move without the card changing size, so React Flow is told to measure them again.
  const measure = useUpdateNodeInternals()
  useEffect(() => measure(node.id), [measure, node.id, layout])
  return (
    <ul className="border-t border-border-default py-1">
      {rows.map(p => <PortRow key={p} node={node} port={p} tw={tw} />)}
      <li className="relative flex h-5 items-center justify-end ps-3 pe-3 text-[10px]">
        <button type="button" className="nodrag truncate font-medium text-accent-600 hover:underline dark:text-accent-400" aria-expanded={open} title={open ? undefined : folded.map(p => portName(node, p, tw)).join(', ')} onClick={() => setOpen(o => !o)}>
          {open ? tw('canvas.node.fewerExits') : tw('canvas.node.moreExits', { count: folded.length })}
        </button>
        {!open && folded.map(p => <Handle key={p} type="source" position={Position.Right} id={p} isConnectable={false} className={PORT_DOT} />)}
      </li>
    </ul>
  )
}

/**
 * The footer of a node that takes sub-nodes: one labelled connector per kind on the bottom edge, with a "+" under it that opens
 * the search for what fits there (hidden once a kind that takes one holds one).
 */
function SlotRow({ id, slots, tw, attached, onAdd }: { id: string; slots: ReturnType<typeof slotsOf>; tw: Tw; attached?: DataAttached; onAdd?: (kind: SubNodeKind) => void }) {
  return (
    <div className="flex h-5 border-t border-dashed border-border-default" data-testid={`wf-slots-${id}`}>
      {slots.map(([kind, cap]) => {
        const count = attached?.[kind] ?? 0
        const full = cap !== null && count >= cap
        return (
          <span key={kind} className="relative flex h-full min-w-0 flex-1 items-center justify-center px-1 text-[10px] text-foreground-muted">
            <span className="truncate" title={tw(`canvas.slot.${kind}`)}>{tw(`canvas.slot.${kind}`)}{cap === 1 && !count ? ' *' : ''}</span>
            <Handle type="target" position={Position.Bottom} id={`${SLOT_PREFIX}${kind}`} className="!h-2.5 !w-2.5 !rounded-sm !border-2 !border-border-default !bg-fuchsia-500" />
            {onAdd && !full && (
              <button
                type="button"
                data-testid={`wf-add-${id}-${kind}`}
                aria-label={tw('canvas.slot.add', { kind: tw(`canvas.slot.${kind}`) })}
                title={tw('canvas.slot.add', { kind: tw(`canvas.slot.${kind}`) })}
                className={`nodrag absolute top-full z-10 mt-2 flex h-4 w-4 items-center justify-center rounded border border-border-default bg-surface text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${count ? 'ms-6' : ''}`}
                onClick={e => {
                  e.stopPropagation()
                  onAdd(kind)
                }}
              >
                <Plus size={11} aria-hidden />
              </button>
            )}
          </span>
        )
      })}
    </div>
  )
}

type DataAttached = NonNullable<WfNodeData['attached']>

'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, Loader2, Play } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { nodeSpec, visibleFields as manifestVisibleFields } from '@controller/lib/outreach/workflows/node-manifest'
import type { ExecuteMode } from '@controller/lib/outreach/workflows/items/api-types'
import type { RunData } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { fillDefaults, isTrigger } from '../graph-utils'
import { localField, visibleFields, type NodePatch } from '../Inspector'
import { useNodeText } from '../node-text'
import ParamField from '../params/ParamField'
import type { Options } from '../types'
import { ItemsProvider, type InsertTarget } from './context'
import InputPane from './InputPane'
import type { DataView } from './ItemsDataView'
import OutputPane from './OutputPane'
import { inputView, outputView, pinnedItems } from './run-model'
import SettingsTab from './SettingsTab'
import { tokenFor } from './drag'
import TriggerPanel, { ChatUrlPanel, hasTriggerPanel, isChatTrigger } from './TriggerPanel'
import { IT } from './text'
import { forward } from '@/lib/shared/reading-direction'

const MIN_SIDE = 220
const MAX_SIDE = 640

/** A drag bar between two columns: pointer drag or the arrow keys resize. dx counts from the start side. */
function Resizer({ label, onMove }: { label: string; onMove: (dx: number) => void }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      className="w-1.5 cursor-col-resize border-s border-border-default hover:bg-surface-secondary focus-visible:bg-surface-secondary focus-visible:outline-none"
      onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          onMove((e.key === 'ArrowLeft' ? -16 : 16) * forward(e.currentTarget))
        }
      }}
      onPointerDown={e => {
        e.preventDefault()
        const bar = e.currentTarget
        bar.setPointerCapture(e.pointerId)
        let last = e.clientX
        const move = (ev: PointerEvent) => {
          onMove((ev.clientX - last) * forward(bar))
          last = ev.clientX
        }
        const up = () => {
          bar.removeEventListener('pointermove', move)
          bar.removeEventListener('pointerup', up)
        }
        bar.addEventListener('pointermove', move)
        bar.addEventListener('pointerup', up)
      }}
    />
  )
}

/**
 * n8n's node view: the items that reached the node (left), its parameters and settings (centre) and what it put out (right),
 * full screen over the canvas. Esc or "Back to canvas" closes it.
 */
export default function NodeView({ workflowId, node, graph, runData, options, running, readOnly, onClose, onChange, onExecute, onPin, onSave }: {
  workflowId: string
  node: WorkflowNode
  graph: WorkflowGraph
  runData: RunData | null
  options: Options
  /** The node being run ('workflow' for a whole run), or null. */
  running: string | null
  readOnly?: boolean
  onClose: () => void
  onChange: (patch: NodePatch) => void
  onExecute: (mode: ExecuteMode, nodeId: string) => void
  onPin: (nodeId: string, items: { json: Record<string, unknown> }[] | null) => void
  /** Saves the draft now (the trigger panel's test address is matched against the saved draft). */
  onSave?: () => Promise<boolean>
}) {
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const spec = nodeSpec(node.type)
  const [tab, setTab] = useState<'parameters' | 'settings'>('parameters')
  const [widths, setWidths] = useState({ left: 340, right: 380 })
  const [inView, setInView] = useState<DataView>('schema')
  const [outView, setOutView] = useState<DataView>('table')
  const [parentPick, setParentPick] = useState<string | null>(null)
  const [runPick, setRunPick] = useState<number | null>(null)
  const [outRun, setOutRun] = useState<number | null>(null)
  const [port, setPort] = useState(0)
  const [name, setName] = useState<string | null>(null)
  const target = useRef<InsertTarget | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    root.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  const input = useMemo(() => inputView(graph, runData, node.id, { parent: parentPick, run: runPick }), [graph, runData, node.id, parentPick, runPick])
  const out = useMemo(() => outputView(runData, node.id, outRun), [runData, node.id, outRun])
  const pinned = pinnedItems(graph, node.id)
  const fields = useMemo(() => (spec ? visibleFields(node, spec.fields).map(f => localField(node, f, words, tw)) : []), [node, spec, words, tw])
  const params = fields.filter(f => !f.nodeSetting)
  if (!spec) return null

  const setField = (key: string, v: unknown) => {
    const next = { ...node.config, [key]: v }
    const dependents = spec.fields.filter(f => f.dependsOn?.includes(key)).map(f => f.key)
    if (key !== 'resource' && key !== 'operation' && !dependents.length) return onChange({ config: next })
    // A new resource or operation starts the form over, as in the side panel.
    if (key === 'resource') next.operation = ''
    for (const d of dependents) delete next[d]
    const filled = fillDefaults(node.type, next)
    const shown = new Set(manifestVisibleFields(spec, filled).map(f => f.key))
    for (const f of spec.fields) if (!shown.has(f.key) && !f.toolOnly) delete filled[f.key]
    onChange({ config: filled })
  }
  const commitName = () => {
    if (name !== null && name.trim() !== (node.label ?? '')) onChange({ label: name.trim() })
    setName(null)
  }
  const field = (f: (typeof fields)[number]) => (
    <div key={f.key} className="space-y-1 text-xs text-foreground-muted">
      {f.kind !== 'notice' && <span className="block min-w-0 truncate" title={f.label}>{f.label}</span>}
      <ParamField spec={f} value={node.config?.[f.key]} onChange={v => setField(f.key, v)} options={options} disabled={readOnly} config={node.config} graph={graph} nodeId={node.id} onPatchConfig={p => onChange({ config: { ...node.config, ...p } })} />
      {f.help && f.kind !== 'args' && f.kind !== 'notice' && <p className="text-[11px]">{f.help}</p>}
    </div>
  )
  const side = (v: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, v))
  const busy = running !== null
  const isRunning = running === node.id
  const body = (
    <div ref={root} tabIndex={-1} role="dialog" aria-modal="true" aria-label={words.title(node)} data-testid="node-view" className="fixed inset-0 z-[90] flex flex-col bg-surface text-foreground focus:outline-none">
      <header className="flex items-center gap-3 border-b border-border-default bg-surface-elevated px-4 py-2">
        <button type="button" className={btnGhost} onClick={onClose}>
          <ArrowLeft size={14} aria-hidden /> {IT.backToCanvas}
        </button>
        <div className="w-72 max-w-full">
          <TextInput aria-label={IT.nodeName} disabled={readOnly} placeholder={words.label(node.type)} value={name ?? node.label ?? ''} onChange={e => setName(e.target.value)} onBlur={commitName} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />
        </div>
        <span className="min-w-0 truncate text-xs text-foreground-muted">{words.label(node.type)}</span>
      </header>
      <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: `${widths.left}px 6px minmax(0,1fr) 6px ${widths.right}px` }}>
        <InputPane
          view={inView}
          input={input}
          isTrigger={isTrigger(node)}
          running={busy}
          onView={setInView}
          onParent={id => { setParentPick(id); setRunPick(null) }}
          onRun={setRunPick}
          onExecutePrevious={id => onExecute('step', id)}
          onPick={(r, segs) => target.current?.insert(tokenFor(r, segs))}
        />
        <Resizer label="Resize input" onMove={dx => setWidths(w => ({ ...w, left: side(w.left + dx) }))} />
        <section className="flex min-h-0 min-w-0 flex-col" aria-label={words.title(node)} data-testid="ndv-center">
          <div className="flex flex-wrap items-center gap-2 border-b border-border-default px-4 py-2">
            <SegmentedControl ariaLabel="Node" value={tab} onChange={setTab} options={[{ value: 'parameters', label: IT.parameters }, { value: 'settings', label: IT.settings }]} />
            <button type="button" className={`${btnPrimary} ms-auto`} disabled={busy} onClick={() => onExecute('step', node.id)}>
              {isRunning ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Play size={14} aria-hidden />} {isRunning ? IT.running : IT.executeStep}
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-4 py-4">
            <ItemsProvider workflowId={workflowId} graph={graph} nodeId={node.id} runData={runData} inputCount={input.items.length} target={target}>
              {tab === 'settings' ? (
                <SettingsTab settings={node.settings} disabled={readOnly} onChange={settings => onChange({ settings })}>
                  {fields.filter(f => f.nodeSetting).map(field)}
                </SettingsTab>
              ) : (
                <div className="space-y-6" data-testid="ndv-parameters">
                  <p className="text-xs text-foreground-muted">{words.description(node.type)}</p>
                  {isChatTrigger(node) && <ChatUrlPanel workflowId={workflowId} node={node} />}
                  {hasTriggerPanel(node) && <TriggerPanel workflowId={workflowId} node={node} readOnly={readOnly} busy={busy} onSave={onSave} onExecute={() => onExecute('step', node.id)} />}
                  {params.map(field)}
                  {params.length === 0 && <p className="text-xs text-foreground-muted">This node has no parameters.</p>}
                </div>
              )}
            </ItemsProvider>
          </div>
        </section>
        <Resizer label="Resize output" onMove={dx => setWidths(w => ({ ...w, right: side(w.right - dx) }))} />
        <OutputPane
          node={node}
          out={out}
          pinned={pinned}
          view={outView}
          port={port}
          readOnly={readOnly}
          running={busy}
          onView={setOutView}
          onPort={setPort}
          onRun={setOutRun}
          onPin={items => onPin(node.id, items)}
          onExecute={() => onExecute('step', node.id)}
        />
      </div>
    </div>
  )
  return typeof document === 'undefined' ? null : createPortal(body, document.body)
}

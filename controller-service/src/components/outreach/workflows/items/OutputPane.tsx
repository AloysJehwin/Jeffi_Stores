'use client'

import { useState } from 'react'
import { Pencil, Pin, PinOff } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Badge, btnGhost, btnPrimary } from '@/components/admin/kit/core'
import { TextArea } from '@/components/admin/kit/form'
import AdminSelect from '@/components/admin/AdminSelect'
import { nodePorts } from '@controller/lib/outreach/workflows/node-manifest'
import type { Item } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowNode } from '@controller/lib/outreach/workflows/types'
import { portName } from '../graph-utils'
import ItemsDataView, { ViewTabs, type DataView } from './ItemsDataView'
import type { OutputView } from './run-model'
import { IT } from './text'

/** What the pinned data is as text, and back: a JSON list of objects (one object counts as one item). */
const pinText = (items: readonly Item[]) => JSON.stringify(items.map(i => i.json), null, 2)
function parsePin(text: string): { json: Record<string, unknown> }[] | null {
  try {
    const v: unknown = JSON.parse(text)
    const list = Array.isArray(v) ? v : [v]
    return list.length && list.every(x => x && typeof x === 'object' && !Array.isArray(x)) ? list.map(x => ({ json: x as Record<string, unknown> })) : null
  } catch {
    return null
  }
}

/** RIGHT column: the node's last run output, a tab per output branch, the error panel, and pinning. */
export default function OutputPane({ node, out, pinned, view, port, readOnly, running, onView, onPort, onRun, onPin, onExecute }: {
  node: WorkflowNode
  out: OutputView
  /** The node's pinned items (graph.pinData), if any. */
  pinned: Item[] | null
  view: DataView
  port: number
  readOnly?: boolean
  running: boolean
  onView: (v: DataView) => void
  onPort: (slot: number) => void
  onRun: (run: number) => void
  onPin: (items: { json: Record<string, unknown> }[] | null) => void
  onExecute: () => void
}) {
  const tw = useTranslations('controller.workflows')
  const [editing, setEditing] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  const ports = nodePorts(node)
  const run = out.data
  const slot = Math.min(port, Math.max(0, ports.length - 1))
  const items = pinned ?? run?.output?.[slot] ?? []
  const shown = pinned !== null || !!run
  const failed = run?.status === 'error' || !!run?.error
  const startEdit = () => {
    setBad(false)
    setEditing(pinText(items))
  }
  const savePin = () => {
    const next = editing === null ? null : parsePin(editing)
    if (!next) return setBad(true)
    onPin(next)
    setEditing(null)
  }
  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={IT.output} data-testid="ndv-output">
      <header className="flex flex-wrap items-center gap-2 border-b border-border-default px-3 py-2">
        <h3 className="text-sm font-semibold text-foreground">{IT.output}</h3>
        {shown && <Badge>{IT.items(items.length)}</Badge>}
        {pinned !== null && <Badge tone="blue">{IT.hasPin}</Badge>}
        {run && pinned === null && <span className="text-[11px] text-foreground-muted">{`${IT.executedIn(run.executionTime)}`}</span>}
        <div className="ms-auto flex items-center gap-1.5">
          {!readOnly && shown && editing === null && (
            <>
              <button type="button" className={btnGhost} aria-pressed={pinned !== null} onClick={() => onPin(pinned !== null ? null : items.map(i => ({ json: i.json })))} disabled={pinned === null && !items.length}>
                {pinned !== null ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />} {pinned !== null ? IT.unpinData : IT.pinData}
              </button>
              <button type="button" className={btnGhost} onClick={startEdit}>
                <Pencil size={14} aria-hidden /> {IT.editOutput}
              </button>
            </>
          )}
          {shown && editing === null && <ViewTabs view={view} onView={onView} />}
        </div>
      </header>
      {(ports.length > 1 || out.runs.length > 1) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-default px-3 py-2">
          {ports.length > 1 && (
            <div role="tablist" aria-label={IT.output} className="flex min-w-0 flex-wrap gap-1">
              {ports.map((p, i) => (
                <button key={p} type="button" role="tab" aria-selected={i === slot} onClick={() => onPort(i)} className={`inline-flex h-control-sm items-center gap-1.5 rounded-lg border px-2.5 text-xs ${i === slot ? 'border-accent-500 bg-surface-secondary text-foreground' : 'border-border-default text-foreground-muted hover:text-foreground'} ${p === 'error' ? 'text-red-600 dark:text-red-400' : ''}`}>
                  {portName(node, p, tw)}
                  {run && <span className="tabular-nums text-foreground-muted">{run.output?.[i]?.length ?? 0}</span>}
                </button>
              ))}
            </div>
          )}
          {out.runs.length > 1 && (
            <div className="ms-auto min-w-32">
              <AdminSelect ariaLabel="Run" className="w-full" value={String(out.run)} onChange={v => onRun(Number(v))} options={out.runs.map((_, i) => ({ value: String(i), label: IT.runOf(i, out.runs.length) }))} />
            </div>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-3">
        {pinned !== null && editing === null && <p className="rounded-lg border border-border-default bg-surface-secondary px-3 py-2 text-xs text-foreground-secondary">{IT.pinnedHelp}</p>}
        {failed && run && (
          <div role="alert" data-testid="ndv-error" className="space-y-1 rounded-lg border border-red-500 px-3 py-2 text-xs">
            <p className="font-semibold text-red-600 dark:text-red-400">{IT.errorTitle}</p>
            <p className="break-words text-foreground">{run.error?.message}</p>
            {run.error?.description && <p className="break-words text-foreground-muted">{run.error.description}</p>}
            {run.error?.itemIndex != null && <p className="text-foreground-muted">{`${IT.item} ${run.error.itemIndex}`}</p>}
          </div>
        )}
        {editing !== null ? (
          <div className="space-y-2">
            <TextArea aria-label={IT.editOutput} aria-invalid={bad} rows={14} className="font-mono" value={editing} onChange={e => { setEditing(e.target.value); setBad(false) }} />
            {bad && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{IT.invalidJson}</p>}
            <div className="flex gap-2">
              <button type="button" className={btnPrimary} onClick={savePin}>{IT.savePin}</button>
              <button type="button" className={btnGhost} onClick={() => setEditing(null)}>{IT.cancel}</button>
            </div>
          </div>
        ) : !shown ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center" data-testid="ndv-output-empty">
            <p className="text-sm font-medium text-foreground">{IT.noOutput}</p>
            <p className="max-w-xs text-xs text-foreground-muted">{IT.noOutputHelp}</p>
            <button type="button" className={btnGhost} disabled={running} onClick={onExecute}>{IT.executeStep}</button>
          </div>
        ) : items.length === 0 ? (
          !failed && <p className="text-xs text-foreground-muted">{IT.items(0)}</p>
        ) : (
          <ItemsDataView items={items} view={view} />
        )}
      </div>
    </section>
  )
}

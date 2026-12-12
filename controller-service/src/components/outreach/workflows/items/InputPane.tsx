'use client'

import { Play } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { Badge, btnGhost } from '@/components/admin/kit/core'
import { useNodeText } from '../node-text'
import ItemsDataView, { ViewTabs, type DataView } from './ItemsDataView'
import { NODE_ROOT } from './drag'
import type { InputView } from './run-model'
import { IT } from './text'

/** LEFT column: the items that reached the node in the last editor run, from the picked parent and run. */
export default function InputPane({ view, input, isTrigger, running, onView, onParent, onRun, onExecutePrevious, onPick }: {
  view: DataView
  input: InputView
  isTrigger: boolean
  /** A node (or 'workflow') is being run. */
  running: boolean
  onView: (v: DataView) => void
  onParent: (edgeId: string) => void
  onRun: (run: number) => void
  onExecutePrevious: (parentId: string) => void
  onPick: (root: string, segments: (string | number)[]) => void
}) {
  const words = useNodeText()
  const { parents, parent, items } = input
  const primary = parents[0]
  // The first input is $json; any other parent is reached as $('Name').
  const root = parent && primary && parent.edge.id !== primary.edge.id ? `${NODE_ROOT}${words.name(parent.node.type, parent.node.label)}` : 'json'
  const name = (p: (typeof parents)[number]) => words.name(p.node.type, p.node.label)
  return (
    <section className="flex h-full min-h-0 flex-col" aria-label={IT.input} data-testid="ndv-input">
      <header className="flex flex-wrap items-center gap-2 border-b border-border-default px-3 py-2">
        <h3 className="text-sm font-semibold text-foreground">{IT.input}</h3>
        {input.hasData && <Badge>{IT.items(items.length)}</Badge>}
        <div className="ml-auto">{input.hasData && <ViewTabs view={view} onView={onView} />}</div>
      </header>
      {(parents.length > 1 || input.runCount > 1) && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border-default px-3 py-2">
          {parents.length > 1 && (
            <div className="min-w-0 flex-1">
              <AdminSelect ariaLabel={IT.parent} className="w-full" value={parent?.edge.id ?? ''} onChange={onParent} options={parents.map(p => ({ value: p.edge.id, label: `${name(p)}${p.edge.fromPort !== 'out' ? ` (${p.edge.fromPort})` : ''}` }))} />
            </div>
          )}
          {input.runCount > 1 && (
            <div className="min-w-0 flex-1">
              <AdminSelect ariaLabel="Run" className="w-full" value={String(input.run)} onChange={v => onRun(Number(v))} options={Array.from({ length: input.runCount }, (_, i) => ({ value: String(i), label: IT.runOf(i, input.runCount) }))} />
            </div>
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {isTrigger ? (
          <p className="text-xs text-foreground-muted">{IT.noParent}</p>
        ) : !input.hasData ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center" data-testid="ndv-input-empty">
            <p className="text-sm font-medium text-foreground">{`${IT.noInput}. ${IT.executePrevious}`}</p>
            <p className="max-w-xs text-xs text-foreground-muted">{IT.noInputHelp}</p>
            <button type="button" className={btnGhost} disabled={!parent || running} onClick={() => parent && onExecutePrevious(parent.node.id)}>
              <Play size={14} aria-hidden /> {IT.executePrevious}
            </button>
          </div>
        ) : items.length === 0 ? (
          <p className="text-xs text-foreground-muted">{IT.items(0)}</p>
        ) : (
          <ItemsDataView items={items} view={view} root={root} onPick={onPick} />
        )}
      </div>
    </section>
  )
}

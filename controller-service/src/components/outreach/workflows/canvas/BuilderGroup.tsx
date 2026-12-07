'use client'

import { useState } from 'react'
import type { NodeProps } from '@xyflow/react'
import { Boxes, Ungroup } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { NodeGroup } from '@controller/lib/outreach/workflows/types'

export interface BuilderGroupData extends Record<string, unknown> {
  group: NodeGroup
  readOnly?: boolean
  onRename?: (id: string, label: string) => void
  onUngroup?: (id: string) => void
}

/**
 * A builder on the canvas (docs/plans/WORKFLOW_BUILDER_NODES.md): one box drawn around its nodes, which stay ordinary nodes
 * inside it. Only the header takes the pointer (the node sets pointer-events none): dragging it moves them, the body lets clicks through.
 */
export default function BuilderGroupNode({ data, selected }: NodeProps) {
  const d = data as BuilderGroupData
  const g = d.group
  const tw = useTranslations('controller.workflows')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(g.label ?? '')
  const title = g.label?.trim() || tw('canvas.builder.untitled')
  const save = () => {
    setEditing(false)
    if (draft.trim() !== (g.label ?? '').trim()) d.onRename?.(g.id, draft)
  }
  return (
    <div
      data-testid={`wf-group-${g.id}`}
      className={`h-full w-full rounded-xl border-2 border-dashed bg-violet-500/5 ${selected ? 'border-accent-500' : 'border-violet-400/60 dark:border-violet-500/50'}`}
    >
      <div className="pointer-events-auto flex h-8 items-center gap-1.5 rounded-t-xl px-2 text-xs font-semibold text-violet-700 dark:text-violet-300">
        <Boxes size={14} aria-hidden />
        {editing && !d.readOnly ? (
          <input
            autoFocus
            aria-label={tw('canvas.builder.name')}
            value={draft}
            maxLength={80}
            onChange={e => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={e => {
              e.stopPropagation()
              if (e.key === 'Enter') save()
              if (e.key === 'Escape') {
                setDraft(g.label ?? '')
                setEditing(false)
              }
            }}
            className="nodrag h-6 min-w-0 flex-1 rounded border border-border-default bg-surface px-1.5 text-xs font-normal text-foreground"
          />
        ) : (
          <button
            type="button"
            disabled={d.readOnly}
            title={d.readOnly ? title : tw('canvas.builder.rename')}
            onDoubleClick={() => {
              setDraft(g.label ?? '')
              setEditing(true)
            }}
            className="min-w-0 flex-1 truncate text-left disabled:cursor-default"
          >
            {title}
          </button>
        )}
        <span className="shrink-0 text-[10px] font-normal text-foreground-muted">{tw('canvas.builder.count', { count: g.nodes.length })}</span>
        {!d.readOnly && (
          <button
            type="button"
            onClick={() => d.onUngroup?.(g.id)}
            title={tw('canvas.builder.ungroup')}
            aria-label={tw('canvas.builder.ungroup')}
            className="nodrag flex h-6 w-6 shrink-0 items-center justify-center rounded text-foreground-muted hover:bg-surface-secondary hover:text-foreground"
          >
            <Ungroup size={13} aria-hidden />
          </button>
        )}
      </div>
    </div>
  )
}

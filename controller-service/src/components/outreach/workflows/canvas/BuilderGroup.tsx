'use client'

import { useState } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Boxes, ChevronDown, ChevronRight, Trash2, TriangleAlert, Ungroup } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/admin/kit/core'
import type { NodeGroup } from '@controller/lib/outreach/workflows/types'
import { BUILDER_HANDLE, type BuilderStatus } from './builder-view'
import { groupStyle } from './group-colors'

export interface BuilderGroupData extends Record<string, unknown> {
  group: NodeGroup
  readOnly?: boolean
  /** Drawn as one card with a summary instead of a box around its nodes. */
  collapsed?: boolean
  /** How the run on screen went across its steps; null or absent when no run is shown. */
  status?: BuilderStatus | null
  /** Validation errors among its nodes. */
  errors?: number
  onRename?: (id: string, label: string) => void
  onUngroup?: (id: string) => void
  onToggle?: (id: string) => void
  /** Asks whether to keep or delete the nodes inside. */
  onDelete?: (id: string) => void
}

const STATUS_TONE: Record<BuilderStatus, 'red' | 'amber' | 'blue' | 'green' | 'muted'> = { failed: 'red', waiting: 'amber', running: 'blue', done: 'green', partial: 'muted', idle: 'muted' }
const ICON_BTN = 'nodrag flex h-6 w-6 shrink-0 items-center justify-center rounded text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'

/**
 * A builder on the canvas (infra/docs/plans/WORKFLOW_BUILDER_NODES.md): a tinted frame with a header bar around its nodes, which
 * stay separate cards with their own edges. Only the header takes the pointer (the node sets pointer-events none): dragging
 * it moves them, the body lets clicks through. Collapsed, it is one card with the node count and the overall status.
 */
export default function BuilderGroupNode({ data, selected }: NodeProps) {
  const d = data as BuilderGroupData
  const g = d.group
  const tw = useTranslations('controller.workflows')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(g.label ?? '')
  const style = groupStyle(g)
  const title = g.label?.trim() || tw('canvas.builder.untitled')
  const save = () => {
    setEditing(false)
    if (draft.trim() !== (g.label ?? '').trim()) d.onRename?.(g.id, draft)
  }
  const status = d.status ? <Badge tone={STATUS_TONE[d.status]}>{tw(`canvas.builder.status.${d.status}`)}</Badge> : null
  const errors = d.errors ? (
    <span title={tw('canvas.builder.errors', { count: d.errors })} className="flex shrink-0 items-center gap-0.5 text-[10px] font-normal text-red-600 dark:text-red-400">
      <TriangleAlert size={11} aria-hidden />
      {d.errors}
    </span>
  ) : null
  const count = <span title={tw('canvas.builder.count', { count: g.nodes.length })} className="min-w-0 truncate text-[10px] font-normal text-foreground-muted">{tw('canvas.builder.count', { count: g.nodes.length })}</span>
  const toggle = d.onToggle && (
    <button
      type="button"
      onClick={() => d.onToggle?.(g.id)}
      title={d.collapsed ? tw('canvas.builder.expand') : tw('canvas.builder.collapse')}
      aria-label={d.collapsed ? tw('canvas.builder.expand') : tw('canvas.builder.collapse')}
      aria-expanded={!d.collapsed}
      className={ICON_BTN}
    >
      {d.collapsed ? <ChevronRight size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
    </button>
  )

  if (d.collapsed) {
    return (
      <div
        data-testid={`wf-group-${g.id}`}
        data-collapsed="true"
        className={`pointer-events-auto relative h-full w-full rounded-xl border-2 border-dashed bg-surface-elevated shadow-sm ${style.text} ${selected ? 'border-accent-500' : style.border}`}
      >
        <Handle type="target" position={Position.Left} id="in" className="!h-2.5 !w-2.5 !border-2 !border-border-default !bg-surface" />
        <Handle type="source" position={Position.Right} id="out" className="!h-2.5 !w-2.5 !border-2 !border-border-default !bg-accent-500" />
        <div className="flex h-full flex-col justify-center gap-1 px-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Boxes size={14} aria-hidden className="shrink-0" />
            <span className="min-w-0 flex-1 truncate" title={g.description || title}>{title}</span>
            {toggle}
          </div>
          <div className="flex items-center gap-2">
            {count}
            {errors}
            {status}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div
      data-testid={`wf-group-${g.id}`}
      className={`h-full w-full rounded-xl border-2 border-dashed ${style.fill} ${selected ? 'border-accent-500' : style.border}`}
    >
      <div className={`${BUILDER_HANDLE} pointer-events-auto flex h-8 cursor-grab items-center gap-1.5 rounded-t-[10px] border-b px-2 text-xs font-semibold ${style.header} ${style.text}`}>
        <Boxes size={14} aria-hidden className="shrink-0" />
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
            className="nodrag h-6 min-w-0 flex-1 rounded border border-border-default bg-surface px-1.5 text-xs font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          />
        ) : (
          <button
            type="button"
            title={g.description || (d.readOnly ? title : `${title}: ${tw('canvas.builder.rename')}`)}
            onDoubleClick={() => {
              if (d.readOnly) return
              setDraft(g.label ?? '')
              setEditing(true)
            }}
            className="min-w-0 flex-1 cursor-grab truncate rounded text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          >
            {title}
          </button>
        )}
        {errors}
        {status}
        {count}
        {toggle}
        {!d.readOnly && (
          <>
            <button type="button" onClick={() => d.onUngroup?.(g.id)} title={tw('canvas.builder.ungroup')} aria-label={tw('canvas.builder.ungroup')} className={ICON_BTN}>
              <Ungroup size={13} aria-hidden />
            </button>
            {d.onDelete && (
              <button type="button" onClick={() => d.onDelete?.(g.id)} title={tw('canvas.builder.delete')} aria-label={tw('canvas.builder.delete')} className={ICON_BTN}>
                <Trash2 size={13} aria-hidden />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

'use client'

import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { api, Badge } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { diffGraphs, summarizeDiff } from '@controller/lib/outreach/workflows/graph-diff'
import type { WorkflowGraph, WorkflowVersionRow } from '@controller/lib/outreach/workflows/types'
import { WF_API } from './types'

const DRAFT = 'draft'
const when = (iso: string) => new Date(iso).toLocaleString()

/** Side panel: the published versions, a diff of any two (or a version and the draft), and restore to draft. */
export default function VersionsPanel({ workflowId, versions, currentVersionId, draft, disabled, onRestored, onClose }: {
  workflowId: string
  versions: WorkflowVersionRow[]
  currentVersionId: string | null
  draft: WorkflowGraph
  disabled?: boolean
  onRestored: () => void | Promise<void>
  onClose: () => void
}) {
  const sorted = useMemo(() => [...versions].sort((a, b) => b.version - a.version), [versions])
  const [left, setLeft] = useState(currentVersionId && versions.some(v => v.id === currentVersionId) ? currentVersionId : sorted[0]?.id ?? '')
  const [right, setRight] = useState(DRAFT)
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const graphOf = (id: string): WorkflowGraph | null => (id === DRAFT ? draft : versions.find(v => v.id === id)?.graph ?? null)
  const a = graphOf(left)
  const b = graphOf(right)
  const diff = useMemo(() => (a && b ? diffGraphs(a, b) : null), [a, b])
  const opts = sorted.map(v => ({ value: v.id, label: `v${v.version}` }))
  const nodeLabel = (n: { label?: string; type: string }) => n.label?.trim() || n.type

  async function restore(id: string) {
    setBusy(true)
    setError(null)
    const { ok, data } = await api(`${WF_API}/${workflowId}/versions/${id}/restore`, { method: 'POST' })
    setBusy(false)
    setConfirm(null)
    if (!ok) return setError(data.error || 'Could not restore the version')
    await onRestored()
  }

  return (
    <div className="space-y-4" data-testid="versions-panel">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">Versions</p>
        <IconButton icon={X} label="Close versions" onClick={onClose} />
      </div>
      {sorted.length === 0 ? (
        <p className="text-sm text-foreground-muted">Nothing is published yet.</p>
      ) : (
        <>
          <ul className="space-y-2">
            {sorted.map(v => (
              <li key={v.id} className="rounded-lg border border-border-default p-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">v{v.version}</span>
                  {v.id === currentVersionId && <Badge tone="green">Published</Badge>}
                </div>
                <p className="mt-0.5 text-foreground-muted">{when(v.created_at)}{v.created_by ? ` · ${v.created_by}` : ''}</p>
                {(v as { note?: string | null }).note && <p className="mt-0.5 break-words text-foreground" data-testid={`version-note-${v.version}`}>{(v as { note?: string | null }).note}</p>}
                {!disabled && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <FormButton type="button" variant="secondary" disabled={busy} onClick={() => (confirm === v.id ? void restore(v.id) : setConfirm(v.id))}>
                      {confirm === v.id ? 'Confirm restore' : 'Restore to draft'}
                    </FormButton>
                    {confirm === v.id && <span className="text-[11px] text-foreground-muted">Replaces the draft; publish to make it live</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="space-y-2 text-xs text-foreground-muted">
            <p className="font-semibold text-foreground">Compare</p>
            <AdminSelect ariaLabel="Compare from" value={left} onChange={setLeft} options={opts} />
            <AdminSelect ariaLabel="Compare to" value={right} onChange={setRight} options={[...opts, { value: DRAFT, label: 'Draft' }]} />
            {diff && (
              <div className="space-y-2" data-testid="version-diff">
                <p className="font-medium text-foreground">{summarizeDiff(diff)}</p>
                {diff.addedNodes.map(n => <p key={`a${n.id}`} className="text-green-700 dark:text-green-400">+ {nodeLabel(n)}</p>)}
                {diff.removedNodes.map(n => <p key={`r${n.id}`} className="text-red-600 dark:text-red-400">− {nodeLabel(n)}</p>)}
                {diff.changedNodes.map(c => <p key={`c${c.id}`}><span className="font-medium text-foreground">{c.label}</span>: {c.changes.join(', ')}</p>)}
                {diff.addedEdges.map(e => <p key={`ae${e.from}${e.fromPort}${e.to}`} className="text-green-700 dark:text-green-400">+ {e.from} ({e.fromPort}) → {e.to}</p>)}
                {diff.removedEdges.map(e => <p key={`re${e.from}${e.fromPort}${e.to}`} className="text-red-600 dark:text-red-400">− {e.from} ({e.fromPort}) → {e.to}</p>)}
              </div>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

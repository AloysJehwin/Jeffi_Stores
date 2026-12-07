'use client'

import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { api, Badge } from '@/components/admin/kit/core'
import { FormButton } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AdminSelect from '@/components/admin/AdminSelect'
import { diffGraphs, type GraphDiff } from '@controller/lib/outreach/workflows/graph-diff'
import type { WorkflowGraph, WorkflowVersionRow } from '@controller/lib/outreach/workflows/types'
import { portName } from './graph-utils'
import { useNodeText } from './node-text'
import { WF_API } from './types'

const DRAFT = 'draft'

/** The diff in one line, as graph-diff's summarizeDiff words it. */
function diffSummary(d: GraphDiff, tw: ReturnType<typeof useTranslations<'controller.workflows'>>): string {
  const parts = [
    d.addedNodes.length && tw('versions.added', { count: d.addedNodes.length }),
    d.removedNodes.length && tw('versions.removed', { count: d.removedNodes.length }),
    d.changedNodes.length && tw('versions.changed', { count: d.changedNodes.length }),
    d.addedEdges.length && tw('versions.connectionsAdded', { count: d.addedEdges.length }),
    d.removedEdges.length && tw('versions.connectionsRemoved', { count: d.removedEdges.length }),
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : tw('versions.noChanges')
}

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
  const tw = useTranslations('controller.workflows')
  const words = useNodeText()
  const fmt = createFormatters(useLocale())
  const when = (iso: string) => fmt.date(iso, { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })

  const graphOf = (id: string): WorkflowGraph | null => (id === DRAFT ? draft : versions.find(v => v.id === id)?.graph ?? null)
  const a = graphOf(left)
  const b = graphOf(right)
  const diff = useMemo(() => (a && b ? diffGraphs(a, b) : null), [a, b])
  const opts = sorted.map(v => ({ value: v.id, label: `v${v.version}` }))
  const nodeLabel = (n: { label?: string; type: string }) => (n.label?.trim() ? words.name(n.type, n.label) : n.type)
  const port = (g: WorkflowGraph | null, e: { from: string; fromPort: string }) => portName(g?.nodes.find(n => n.id === e.from), e.fromPort, tw)
  const changedName = (c: { id: string; label: string }) => {
    const n = b?.nodes.find(x => x.id === c.id)
    return n ? nodeLabel(n) : c.label
  }

  async function restore(id: string) {
    setBusy(true)
    setError(null)
    const { ok, data } = await api(`${WF_API}/${workflowId}/versions/${id}/restore`, { method: 'POST' })
    setBusy(false)
    setConfirm(null)
    if (!ok) return setError(data.error || tw('versions.restoreFailed'))
    await onRestored()
  }

  return (
    <div className="space-y-4 break-words" data-testid="versions-panel">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">{tw('versions.title')}</p>
        <IconButton icon={X} label={tw('versions.close')} tooltipPosition="left" onClick={onClose} />
      </div>
      {sorted.length === 0 ? (
        <p className="text-sm text-foreground-muted">{tw('versions.none')}</p>
      ) : (
        <>
          <ul className="space-y-2">
            {sorted.map(v => (
              <li key={v.id} className="rounded-lg border border-border-default p-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-foreground">v{v.version}</span>
                  {v.id === currentVersionId && <Badge tone="green">{tw('versions.published')}</Badge>}
                </div>
                <p className="mt-0.5 text-foreground-muted">{when(v.created_at)}{v.created_by ? ` · ${v.created_by}` : ''}</p>
                {(v as { note?: string | null }).note && <p className="mt-0.5 break-words text-foreground" data-testid={`version-note-${v.version}`}>{(v as { note?: string | null }).note}</p>}
                {!disabled && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <FormButton type="button" variant="secondary" disabled={busy} onClick={() => (confirm === v.id ? void restore(v.id) : setConfirm(v.id))}>
                      {confirm === v.id ? tw('versions.confirmRestore') : tw('versions.restore')}
                    </FormButton>
                    {confirm === v.id && <span className="text-[11px] text-foreground-muted">{tw('versions.restoreHint')}</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="space-y-2 text-xs text-foreground-muted">
            <p className="font-semibold text-foreground">{tw('versions.compare')}</p>
            <AdminSelect ariaLabel={tw('versions.compareFrom')} value={left} onChange={setLeft} options={opts} />
            <AdminSelect ariaLabel={tw('versions.compareTo')} value={right} onChange={setRight} options={[...opts, { value: DRAFT, label: tw('versions.draft') }]} />
            {diff && (
              <div className="space-y-2" data-testid="version-diff">
                <p className="font-medium text-foreground">{diffSummary(diff, tw)}</p>
                {diff.addedNodes.map(n => <p key={`a${n.id}`} className="text-green-700 dark:text-green-400">+ {nodeLabel(n)}</p>)}
                {diff.removedNodes.map(n => <p key={`r${n.id}`} className="text-red-600 dark:text-red-400">− {nodeLabel(n)}</p>)}
                {diff.changedNodes.map(c => <p key={`c${c.id}`}><span className="font-medium text-foreground">{changedName(c)}</span>: {c.changes.join(', ')}</p>)}
                {diff.addedEdges.map(e => <p key={`ae${e.from}${e.fromPort}${e.to}`} className="text-green-700 dark:text-green-400">+ {e.from} ({port(b, e)}) → {e.to}</p>)}
                {diff.removedEdges.map(e => <p key={`re${e.from}${e.fromPort}${e.to}`} className="text-red-600 dark:text-red-400">− {e.from} ({port(a, e)}) → {e.to}</p>)}
              </div>
            )}
          </div>
        </>
      )}
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

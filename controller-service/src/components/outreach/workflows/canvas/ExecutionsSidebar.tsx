'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { api, Badge } from '@/components/admin/kit/core'
import IconButton from '@/components/ui/IconButton'
import { RUN_STATUS_TONE, WF_API, type RunListRow } from '../types'

/** This workflow's recent runs beside the canvas; picking one draws it on the graph (the run overlay). */
export default function ExecutionsSidebar({ workflowId, selectedRunId, onSelect, onClose, refreshKey = 0 }: { workflowId: string; selectedRunId: string | null; onSelect: (runId: string | null) => void; onClose: () => void; refreshKey?: number }) {
  const [rows, setRows] = useState<RunListRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const tw = useTranslations('controller.workflows')
  const fmt = createFormatters(useLocale())
  const load = useCallback(async () => {
    const { ok, data } = await api<{ runs: RunListRow[] }>(`${WF_API}/${workflowId}/runs`)
    if (!ok) return setError(data.error || tw('canvas.executions.loadError'))
    setError(null)
    setRows(data.runs.slice(0, 50))
  }, [workflowId, tw])
  useEffect(() => {
    load()
  }, [load, refreshKey])
  useEffect(() => {
    const t = setInterval(load, 15000)
    return () => clearInterval(t)
  }, [load])

  return (
    <aside aria-label={tw('canvas.executions.title')} data-testid="executions-sidebar" className="nodrag pointer-events-auto flex min-h-0 w-64 max-w-full flex-1 flex-col rounded-lg border border-border-default bg-surface-elevated shadow-lg">
      <div className="flex items-center gap-1 border-b border-border-default px-3 py-2">
        <h3 className="min-w-0 truncate text-xs font-semibold text-foreground">{tw('canvas.executions.title')}</h3>
        <span className="ms-auto flex items-center gap-1">
          <IconButton icon={RefreshCw} label={tw('canvas.executions.refresh')} onClick={load} />
          <IconButton icon={X} label={tw('canvas.executions.close')} onClick={onClose} />
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {error ? (
          <p className="break-words text-xs text-red-600 dark:text-red-400">{error}</p>
        ) : !rows ? (
          <div className="h-16 animate-pulse rounded bg-surface-secondary" />
        ) : rows.length === 0 ? (
          <p className="text-xs text-foreground-muted">{tw('canvas.executions.none')}</p>
        ) : (
          <ul className="space-y-1">
            {rows.map(r => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-pressed={selectedRunId === r.id}
                  onClick={() => onSelect(selectedRunId === r.id ? null : r.id)}
                  className={`w-full rounded-md border px-2 py-1.5 text-start text-xs ${selectedRunId === r.id ? 'border-accent-500 bg-surface-secondary' : 'border-border-default hover:bg-surface-secondary'}`}
                >
                  <span className="flex items-center gap-1.5">
                    {/* i18n-keys: controller.workflows.canvas.runStatus.* */}
                    <Badge tone={RUN_STATUS_TONE[r.status] ?? 'muted'}>{tw.has(`canvas.runStatus.${r.status}`) ? tw(`canvas.runStatus.${r.status}`) : r.status}</Badge>
                    <span className="ms-auto text-[10px] text-foreground-muted">{r.started_at ? fmt.date(r.started_at, { dateStyle: 'medium', timeStyle: 'short' }) : '-'}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-foreground">{r.contact?.name ?? r.subject?.label ?? '-'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}

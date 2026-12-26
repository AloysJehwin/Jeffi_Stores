'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api } from '@/components/admin/kit/core'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import type { FailurePeriod, TopFailure } from '@controller/lib/outreach/workflows/runs'
import { useNodeText } from '../workflows/node-text'
import { WF_API } from '../workflows/types'
import BulkBar from './BulkBar'

// `label` is a key under runs.failures.
// i18n-keys: controller.workflows.runs.failures.*
const PERIODS: { value: FailurePeriod; label: string }[] = [
  { value: '24h', label: 'day' },
  { value: '7d', label: 'week' },
  { value: '30d', label: 'month' },
]

/** Failed runs grouped by workflow, node and error code over a period; each group re-runs all of its runs from that node. */
export default function TopFailures({ onFilter }: { onFilter?: (g: TopFailure) => void }) {
  const tr = useTranslations('controller.workflows.runs')
  const nt = useNodeText()
  const [period, setPeriod] = useState<FailurePeriod>('24h')
  const [data, setData] = useState<{ since: string; groups: TopFailure[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    setData(null)
    api<{ since: string; groups: TopFailure[] }>(`${WF_API}/runs/top-failures?period=${period}`).then(({ ok, data: d }) => {
      if (!live) return
      if (!ok) return setError(d.error || tr('failures.loadFailed'))
      setError(null)
      setData(d)
    })
    return () => {
      live = false
    }
  }, [period, tr])

  return (
    <div className="mb-4 rounded-lg border border-border-default p-3" data-testid="top-failures">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-foreground">{tr('failures.title')}</p>
        <SegmentedControl ariaLabel={tr('failures.periodAria')} value={period} onChange={setPeriod} options={PERIODS.map(p => ({ value: p.value, label: tr(`failures.${p.label}`) }))} />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>
      ) : !data ? (
        <div className="h-12 animate-pulse rounded-lg bg-surface-secondary" />
      ) : !data.groups.length ? (
        <p className="text-sm text-foreground-muted">{tr('failures.none')}</p>
      ) : (
        <ul className="divide-y divide-border-default/60">
          {data.groups.map(g => {
            const node = g.nodeType ? nt.label(g.nodeType) : tr('failures.noStep')
            return (
              <li key={`${g.workflowId}:${g.nodeId}:${g.code}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <button type="button" className="min-w-0 break-words text-start text-sm hover:underline" title={tr('failures.showInList')} onClick={() => onFilter?.(g)}>
                  <span className="font-medium text-foreground">{node}</span>
                  <span className="text-foreground-muted"> · {g.code} · {g.workflowName} · </span>
                  <span className="tabular-nums text-foreground">{tr('failures.count', { count: g.count })}</span>
                </button>
                <BulkBar
                  only
                  label={tr('bulk.rerunAll')}
                  filters={{ workflowId: g.workflowId, status: 'failed', errorCode: g.code, from: data.since, dry: '0', ...(g.nodeId ? { failedNode: g.nodeId } : {}) }}
                />
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

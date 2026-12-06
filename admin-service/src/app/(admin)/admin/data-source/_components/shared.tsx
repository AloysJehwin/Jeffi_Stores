'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { api, Badge, type Tone } from '@/components/admin/kit/core'

export interface RowResult {
  row: number
  sheet?: string
  sku: string | null
  outcome: 'created' | 'updated' | 'error' | 'warning' | 'deleted'
  message?: string
}
export interface PendingDeletion {
  productId: string
  sku: string
  name: string
}
export interface ImageProgress {
  total: number
  fetched: number
  failed: number
}
export type JobStatus = 'pending' | 'running' | 'done' | 'failed'
export interface ImportJob {
  id: string
  source: 'upload' | 'google_sheet'
  status: JobStatus
  total_rows: number
  processed_rows: number
  created_count: number
  updated_count: number
  error_count: number
  row_results: RowResult[]
  image_progress: ImageProgress | Record<string, never>
  spreadsheet_id?: string | null
  pending_deletions?: PendingDeletion[]
  last_error: string | null
  created_at: string
  updated_at: string
  finished_at: string | null
}
export interface GsheetLastSync {
  id: string
  status: JobStatus
  totalRows: number
  processedRows: number
  createdCount: number
  updatedCount: number
  errorCount: number
  imageProgress: ImageProgress | Record<string, never>
  pendingDeletions: PendingDeletion[]
  lastError: string | null
  createdAt: string
  finishedAt: string | null
}
export interface GsheetStatus {
  enabled: boolean
  connected: boolean
  state?: 'connected' | 'needs_reconnect' | 'not_connected'
  spreadsheetId: string | null
  account?: string | null
  connectedAt?: string | null
  canCreate?: boolean
  connectedVia?: string | null
  lastSync: GsheetLastSync | null
}

export const EMPTY_GSHEET: GsheetStatus = { enabled: true, connected: false, state: 'not_connected', spreadsheetId: null, lastSync: null }

export const ACTIVE = new Set<JobStatus>(['pending', 'running'])

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}`

/** `t` is admin.core, `tc` is common. */
type Translate = ReturnType<typeof useTranslations>

export const sourceLabel = (s: ImportJob['source'], t: Translate) => (s === 'google_sheet' ? t('dataSource.source.sheet') : t('dataSource.source.upload'))

export function jobState(status: JobStatus, errors: number, t: Translate, tc: Translate): { label: string; tone: Tone } {
  if (status === 'pending') return { label: t('dataSource.state.queued'), tone: 'muted' }
  if (status === 'running') return { label: t('dataSource.state.running'), tone: 'blue' }
  if (status === 'failed') return { label: tc('status.failed'), tone: 'red' }
  return errors > 0 ? { label: t('dataSource.state.doneWithErrors'), tone: 'amber' } : { label: t('dataSource.state.done'), tone: 'green' }
}

export function JobBadge({ status, errors }: { status: JobStatus; errors: number }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const s = jobState(status, errors, t, tc)
  return <Badge tone={s.tone}>{s.label}</Badge>
}

/** Elapsed time of a finished job; null while it runs (keeps server and client renders equal). */
export function duration(start: string, end: string | null, t: Translate): string | null {
  if (!end) return null
  const sec = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000))
  if (sec < 60) return t('dataSource.duration.seconds', { seconds: sec })
  const m = Math.floor(sec / 60)
  if (m < 60) return t('dataSource.duration.minutes', { minutes: m, seconds: sec % 60 })
  return t('dataSource.duration.hours', { hours: Math.floor(m / 60), minutes: m % 60 })
}

export const rowRef = (r: Pick<RowResult, 'row' | 'sheet'>, t: Translate) =>
  r.row ? (r.sheet ? t('dataSource.row.inSheet', { sheet: r.sheet, row: r.row }) : t('dataSource.row.plain', { row: r.row })) : '-'

export function Progress({ done, total }: { done: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0
  return (
    <div className="flex items-center gap-2 min-w-[8rem]">
      <div className="h-1.5 flex-1 rounded-full bg-surface-secondary overflow-hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-accent-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs tabular-nums text-foreground-muted">
        {done}/{total}
      </span>
    </div>
  )
}

/** One job, re-fetched every 3s while it is queued or running; polling stops when it finishes. */
export function useJob(id: string | null, nonce = 0): { job: ImportJob | null; error: string | null; loading: boolean } {
  const t = useTranslations('admin.core')
  const [state, setState] = useState<{ id: string; job?: ImportJob; failed?: boolean; error?: string } | null>(null)
  useEffect(() => {
    if (!id) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      try {
        const r = await api<{ job: ImportJob }>(`/api/admin/data-source/jobs/${id}`)
        if (!live) return
        if (r.ok && r.data.job) {
          setState({ id, job: r.data.job })
          if (ACTIVE.has(r.data.job.status)) timer = setTimeout(tick, 3000)
        } else {
          setState({ id, failed: true, error: r.data.error })
        }
      } catch {
        if (live) timer = setTimeout(tick, 6000)
      }
    }
    tick()
    return () => {
      live = false
      if (timer) clearTimeout(timer)
    }
  }, [id, nonce])
  const mine = state && state.id === id ? state : null
  const error = mine?.failed ? mine.error || t('dataSource.job.loadFailed') : null
  return { job: mine?.job ?? null, error, loading: !!id && !mine }
}

export const iconBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-default px-2 sm:px-3 py-1.5 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap'

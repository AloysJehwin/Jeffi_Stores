'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight, History, RotateCcw } from 'lucide-react'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { Badge, Pager, fetchJson, useActionToast, usePagedList, type Tone } from '@/components/admin/kit'
import { HistoryRowsSkeleton } from './ControlsLoadingParts'
import LogValue from './LogValue'
import { OPERATIONS } from './operations'
import { taxonomyOp } from './taxonomy-operations'
import { taxonomyValueWords } from './taxonomy-words'

// History: every Controls change and rollback, newest first. A waiting or running entry shows its progress live;
// a finished one can be rolled back (a job of its own, that appears on top).

type Status = 'queued' | 'running' | 'done' | 'partial' | 'failed'
export interface ControlsLog {
  id: string
  operation: string
  target: 'products' | 'categories' | 'brands'
  status: Status
  value: any
  total: number
  processed: number
  failed_count: number
  failures: { id: string | null; name: string | null; reason: string }[]
  /** A rollback: the rows it left as they were because they were changed since; the first 50 by name. */
  changed_count?: number
  changed_since?: { id: string | null; name: string | null }[]
  error: string | null
  product_count: number
  applied_by: string | null
  applied_at: string
  rolled_back_at: string | null
  is_rollback: boolean
  /** Rows the snapshot holds, per kind; the first rows of the main kind are in sample. */
  counts: Record<string, number>
  sample: any[]
}

const PER_PAGE = 10
const POLL_MS = 1500
const APPLIED_AT: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }
const TONE: Record<Status, Tone> = { queued: 'amber', running: 'blue', done: 'green', partial: 'amber', failed: 'red' }
const isActive = (s: Status) => s === 'queued' || s === 'running'

export default function ControlsHistory({
  refreshKey,
  onActiveChange,
  onEnded,
}: {
  /** Changes when a page part started a job: the list loads again and shows it. */
  refreshKey: number
  onActiveChange: (active: boolean) => void
  /** A job ended: what it changed is shown again. */
  onEnded: () => void
}) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('controls:write')
  const confirm = useConfirm()
  const toast = useActionToast()
  const formatters = useStoreFormatters()
  const [open, setOpen] = useState<string | null>(null)
  const [rollingBack, setRollingBack] = useState<string | null>(null)

  const list = usePagedList<ControlsLog>({
    key: 'controls-logs',
    pageSize: PER_PAGE,
    fetchPage: async (p, signal) => {
      const data = await fetchJson(`/api/admin/controls/rollback?limit=${PER_PAGE}&offset=${(p - 1) * PER_PAGE}`, signal)
      return { rows: data.logs ?? [], hasMore: !!data.hasMore }
    },
  })
  const { rows, reload, setRows } = list
  useLiveRefresh(reload)
  const firstKey = useRef(refreshKey)
  useEffect(() => {
    if (refreshKey !== firstKey.current) reload()
  }, [refreshKey, reload])

  // i18n-keys: admin.core.controls.ops.*
  // i18n-keys: admin.core.controls.taxonomy.ops.*
  function labelOf(log: Pick<ControlsLog, 'operation' | 'target' | 'is_rollback'>): string {
    const known = log.target === 'products' ? OPERATIONS.find(o => o.key === log.operation) : null
    const name =
      log.target !== 'products'
        ? taxonomyOp(log.target, log.operation)
          ? t(`controls.taxonomy.ops.${log.operation}`)
          : log.operation
        : known
          ? t(`controls.ops.${known.key}`)
          : log.operation === 'force_stock_sync'
            ? t('controls.ops.force_stock_sync')
            : log.operation
    return log.is_rollback ? t('controls.jobs.rollbackOf', { label: name }) : name
  }

  const live = rows.find(r => isActive(r.status))
  const liveId = live?.id ?? null
  const report = useRef({ onActiveChange, onEnded, labelOf, reload })
  report.current = { onActiveChange, onEnded, labelOf, reload }
  useEffect(() => {
    report.current.onActiveChange(!!liveId)
  }, [liveId])

  // The running entry is read again every POLL_MS; when it ends the list loads again (counts, rollback marks).
  useEffect(() => {
    if (!liveId) return
    let stopped = false
    const timer = setInterval(async () => {
      try {
        const { job } = await fetchJson<{ job: ControlsLog }>(`/api/admin/controls/jobs/${liveId}`)
        if (stopped || !job) return
        setRows(rs => rs.map(r => (r.id === job.id ? { ...r, ...job } : r)))
        if (isActive(job.status)) return
        stopped = true
        clearInterval(timer)
        const { labelOf: label, onEnded: ended, reload: again } = report.current
        const name = label(job)
        if (job.status === 'done') toast.success(t('controls.jobs.ended.done', { label: name }))
        else if (job.status === 'partial') toast.warning(t('controls.jobs.ended.partial', { label: name, count: job.failed_count }))
        else toast.error(t('controls.jobs.ended.failed', { label: name }))
        again()
        ended()
      } catch {
        // A missed read: the next tick tries again.
      }
    }, POLL_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [liveId, setRows, t, toast])

  async function rollback(log: ControlsLog) {
    const label = labelOf(log)
    setRollingBack(log.id)
    try {
      // What the rollback would leave as it is; without an answer the box says only what it puts back.
      const check = await fetchJson<{ changed: number; legacy: boolean }>(`/api/admin/controls/rollback?check=${log.id}`).catch(() => null)
      const since = check?.legacy ? t('controls.jobs.since.overwrites') : check?.changed ? t('controls.jobs.since.willStay', { count: check.changed }) : ''
      const ok = await confirm({
        title: t('controls.confirm.undoTitle'),
        message: [t('controls.jobs.undoMessage', { label }), since].filter(Boolean).join(' '),
        confirmLabel: t('controls.confirm.yesUndo'),
        cancelLabel: tc('actions.cancel'),
        variant: 'danger',
      })
      if (!ok) return
      await fetchJson('/api/admin/controls/rollback', undefined, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ log_id: log.id }),
      })
      toast.success(t('controls.jobs.rollbackStarted', { label }))
      reload()
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t('controls.errors.rollback'))
    } finally {
      setRollingBack(null)
    }
  }

  function countText(log: ControlsLog): string {
    const n = log.product_count
    if (log.target === 'categories') return t('controls.jobs.categories', { count: n })
    if (log.target === 'brands') return t('controls.jobs.brands', { count: n })
    return t('controls.history.products', { count: n })
  }

  // What else a rollback puts back: variants and units of products, products a category or brand took off sale.
  function alsoText(log: ControlsLog): string {
    const c = log.counts || {}
    const parts =
      log.target === 'products'
        ? [
            c.variants ? t('controls.history.variants', { count: c.variants }) : null,
            c.subs ? t('controls.history.subVariants', { count: c.subs }) : null,
            c.variantUnits ? t('controls.history.variantUnits', { count: c.variantUnits }) : null,
          ]
        : [c.products ? t('controls.history.products', { count: c.products }) : null]
    return parts.filter(Boolean).join(', ')
  }

  function valueOf(log: ControlsLog) {
    if (log.is_rollback) return null
    if (log.target === 'products') return <LogValue def={OPERATIONS.find(o => o.key === log.operation)} value={log.value} />
    const words = taxonomyValueWords(t, tc, log.target, log.operation, log.value)
    return words ? <span className="ms-1 text-foreground-muted [overflow-wrap:anywhere]">— {words}</span> : null
  }

  return (
    <div data-tour="controls.history" className="bg-surface-elevated rounded-xl border border-border-default overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border-default bg-surface-secondary/50">
        <div className="flex items-center gap-3">
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-surface-secondary text-foreground-secondary shrink-0">
            <History className="w-3.5 h-3.5" />
          </span>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">{t('controls.history.title')}</h2>
        </div>
        <button
          type="button"
          onClick={reload}
          disabled={list.pager.loading}
          className="text-xs text-foreground-muted hover:text-foreground disabled:opacity-50 transition-colors max-md:relative max-md:hit-44"
        >
          {list.pager.loading ? t('controls.history.loading') : t('controls.history.refresh')}
        </button>
      </div>
      {list.loading ? (
        <HistoryRowsSkeleton />
      ) : rows.length === 0 && list.error ? (
        <p className="[overflow-wrap:anywhere] px-4 py-3 text-sm text-red-600 dark:text-red-400">{list.error}</p>
      ) : rows.length === 0 ? (
        <p className="px-4 py-3 text-sm text-foreground-muted">{t('controls.history.none')}</p>
      ) : (
        <>
          <div className="divide-y divide-border-default">
            {rows.map(log => {
              const expanded = open === log.id
              const also = alsoText(log)
              const failures = Array.isArray(log.failures) ? log.failures : []
              const changed = Array.isArray(log.changed_since) ? log.changed_since : []
              const changedCount = log.changed_count ?? 0
              const kept = Object.values(log.counts || {}).some(n => n > 0)
              const canRollBack = canWrite && !log.is_rollback && !log.rolled_back_at && !isActive(log.status) && kept
              const main = log.counts?.[log.operation === 'set_images' ? 'productImages' : log.target] ?? 0
              const toggle = () => setOpen(expanded ? null : log.id)
              return (
                <div key={log.id} className={log.rolled_back_at ? 'opacity-50' : ''}>
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={expanded}
                    onClick={toggle}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        toggle()
                      }
                    }}
                    className="w-full flex items-start gap-3 px-4 py-2.5 text-start hover:bg-surface transition-colors cursor-pointer"
                  >
                    <ChevronRight
                      className={`w-3.5 h-3.5 mt-1 shrink-0 text-foreground-muted transition-transform ${expanded ? 'rotate-90' : ''}`}
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="min-w-0 text-sm text-foreground [overflow-wrap:anywhere]">
                          {labelOf(log)}
                          {valueOf(log)}
                        </p>
                        {/* i18n-keys: admin.core.controls.jobs.status.* */}
                        <Badge tone={TONE[log.status] ?? 'muted'}>{t(`controls.jobs.status.${log.status}`)}</Badge>
                      </div>
                      <p className="text-xs text-foreground-muted [overflow-wrap:anywhere]">
                        {countText(log)}
                        {also ? ` (+ ${also})` : ''}
                        {log.applied_by ? ` · ${log.applied_by}` : ''}
                        {' · '}
                        {formatters.date(log.applied_at, APPLIED_AT)}
                        {log.rolled_back_at ? ` · ${t('controls.history.rolledBack')}` : ''}
                      </p>
                      {isActive(log.status) && <Progress processed={log.processed} total={log.total} />}
                      {log.failed_count > 0 && (
                        <p className="text-xs text-red-600 dark:text-red-400">{t('controls.jobs.failedCount', { count: log.failed_count })}</p>
                      )}
                      {changedCount > 0 && (
                        <p className="text-xs text-amber-700 dark:text-amber-400">{t('controls.jobs.since.left', { count: changedCount })}</p>
                      )}
                      {log.error && <p className="text-xs text-red-600 dark:text-red-400 [overflow-wrap:anywhere]">{log.error}</p>}
                    </div>
                    {canRollBack && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation()
                          void rollback(log)
                        }}
                        disabled={!!live || rollingBack === log.id}
                        title={live ? t('controls.jobs.waitForIt') : undefined}
                        // A phone cannot show the title: while a change runs the button waits out of sight.
                        className={`${live ? 'max-md:hidden ' : ''}shrink-0 inline-flex items-center gap-1 px-2.5 py-1 max-md:min-h-control rounded border border-border-secondary text-xs text-foreground-secondary hover:border-red-500/40 hover:text-red-600 transition-colors disabled:opacity-50 disabled:pointer-events-none`}
                      >
                        <RotateCcw className="w-3 h-3" />
                        {t('controls.history.rollback')}
                      </button>
                    )}
                  </div>

                  {expanded && (failures.length > 0 || changed.length > 0 || log.sample?.length > 0) && (
                    <div className="px-4 pb-3 space-y-2 bg-surface">
                      {failures.length > 0 && (
                        <div className="space-y-1 pt-2">
                          <p className="text-xs font-medium text-foreground">{t('controls.jobs.failures')}</p>
                          <ul className="space-y-0.5">
                            {failures.map((f, i) => (
                              <li key={`${f.id}-${i}`} className="text-xs text-foreground-muted [overflow-wrap:anywhere]">
                                <span className="text-foreground-secondary">{f.name || f.id}</span>: {f.reason}
                              </li>
                            ))}
                          </ul>
                          {log.failed_count > failures.length && (
                            <p className="text-[11px] text-foreground-muted">{t('controls.jobs.moreFailures', { count: log.failed_count - failures.length })}</p>
                          )}
                        </div>
                      )}
                      {changed.length > 0 && (
                        <div className="space-y-1 pt-2">
                          <p className="text-xs font-medium text-foreground">{t('controls.jobs.since.list')}</p>
                          <ul className="space-y-0.5">
                            {changed.map((c, i) => (
                              <li key={`${c.id}-${i}`} className="text-xs text-foreground-secondary [overflow-wrap:anywhere]">
                                {c.name || c.id}
                              </li>
                            ))}
                          </ul>
                          {changedCount > changed.length && (
                            <p className="text-[11px] text-foreground-muted">{t('controls.jobs.since.more', { count: changedCount - changed.length })}</p>
                          )}
                        </div>
                      )}
                      {log.sample?.length > 0 && (
                        <div className="space-y-1">
                          {log.sample.map((row, i) => (
                            <SampleRow key={row.id ?? row.product_id ?? i} row={row} />
                          ))}
                          {main > log.sample.length && (
                            <p className="text-[11px] text-foreground-muted">{t('controls.jobs.more', { count: main - log.sample.length })}</p>
                          )}
                          {also && <p className="text-[11px] text-foreground-muted pt-1">{t('controls.history.alsoRestores', { summary: also })}</p>}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <Pager className="px-4 pb-3" control={list.pager} noun={t('controls.history.noun')} />
        </>
      )}
    </div>
  )
}

function Progress({ processed, total }: { processed: number; total: number }) {
  const t = useTranslations('admin.core')
  const pct = total ? Math.min(100, Math.round((processed / total) * 100)) : 0
  return (
    <div className="space-y-1 max-w-md" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={processed}>
      <div className="flex items-center justify-between gap-2 text-[11px] text-foreground-secondary">
        <span>{t('controls.jobs.progress', { processed, total })}</span>
        <span>{pct}%</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-surface-secondary overflow-hidden">
        <div className="h-full bg-accent-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

// A row as it was before: product, category or brand columns, or the image a slot held.
function SampleRow({ row }: { row: any }) {
  const before: Record<string, unknown> = row.before ?? (Array.isArray(row.rows) ? { file_name: row.rows[0]?.file_name } : {})
  return (
    <div className="text-xs border border-border-default rounded p-2 space-y-0.5">
      <p className="font-medium text-foreground [overflow-wrap:anywhere]">{row.name || row.id || row.product_id}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-foreground-muted">
        {Object.entries(before).map(([k, v]) => (
          <span key={k} className="[overflow-wrap:anywhere]">
            <span className="text-foreground-secondary">{k}:</span> {v == null ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v)}
          </span>
        ))}
      </div>
    </div>
  )
}

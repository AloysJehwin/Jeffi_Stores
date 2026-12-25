'use client'

import { Fragment, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Badge, Section, when } from '@/components/admin/kit/core'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { InfiniteFooter, fetchJson, useInfiniteList } from '@/components/admin/kit/infinite'
import { LoadingTable } from '@/components/admin/kit/skeleton'
import { useIsMobile } from '@/hooks/useIsMobile'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import JobDetail from './JobDetail'
import { JobBadge, duration, sheetUrl, sourceLabel, type ImportJob } from './shared'

type StatusFilter = 'all' | 'active' | 'done' | 'with_errors' | 'failed'
type SourceFilter = 'all' | 'upload' | 'google_sheet'

const PAGE = 20

/** Every import this store has run, loaded on scroll and filterable. */
export default function HistoryTab({ refreshKey }: { refreshKey: number }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const tz = useStoreConfig().region?.timeZone
  const [status, setStatus] = useState<StatusFilter>('all')
  const [source, setSource] = useState<SourceFilter>('all')
  const [open, setOpen] = useState<string | null>(null)
  const phone = useIsMobile()

  const list = useInfiniteList<ImportJob>({
    key: `${status}|${source}|${refreshKey}`,
    pageSize: PAGE,
    getKey: j => j.id,
    fetchPage: async (p, signal) => {
      const data = await fetchJson<{ jobs: ImportJob[]; total: number }>(`/api/admin/data-source/jobs?status=${status}&source=${source}&limit=${PAGE}&offset=${(p - 1) * PAGE}`, signal)
      return { rows: data.jobs ?? [], total: data.total ?? 0 }
    },
  })
  const jobs = list.rows
  const total = list.total ?? 0
  const loading = list.loading
  const error = jobs.length ? null : list.error
  const statusOptions: { id: StatusFilter; label: string }[] = [
    { id: 'all', label: t('dataSource.history.all') },
    { id: 'active', label: t('dataSource.history.running') },
    { id: 'with_errors', label: t('dataSource.history.withErrors') },
    { id: 'done', label: t('dataSource.history.clean') },
    { id: 'failed', label: tc('status.failed') },
  ]
  const sourceOptions: { id: SourceFilter; label: string }[] = [
    { id: 'all', label: t('dataSource.history.allSources') },
    { id: 'upload', label: t('dataSource.history.uploads') },
    { id: 'google_sheet', label: t('dataSource.history.sheetSyncs') },
  ]

  return (
    <Section
      title={t('dataSource.history.title', { count: f.number(total) })}
      action={<ExportButton exportKey="data-source.jobs" filters={{ status: status === 'all' ? statusOptions.filter(o => o.id !== 'all').map(o => o.id) : [status], source: source === 'all' ? sourceOptions.filter(o => o.id !== 'all').map(o => o.id) : [source] }} />}
    >
      <div className="flex flex-wrap gap-2 mb-3">
        <Filter options={statusOptions} value={status} onChange={setStatus} label={t('dataSource.history.status')} />
        <Filter options={sourceOptions} value={source} onChange={setSource} label={t('dataSource.history.source')} />
      </div>

      {error ? (
        <p className="[overflow-wrap:anywhere] text-sm text-red-500 py-6 text-center">{error}</p>
      ) : loading ? (
        <LoadingTable
          bare
          rows={6}
          columns={[
            t('dataSource.history.columns.when'),
            t('dataSource.history.columns.source'),
            t('dataSource.history.columns.status'),
            t('dataSource.history.columns.rows'),
            t('dataSource.history.columns.new'),
            t('dataSource.history.columns.updated'),
            t('dataSource.history.columns.skipped'),
            t('dataSource.history.columns.duration'),
          ]}
        />
      ) : jobs.length === 0 ? (
        <p className="text-sm text-foreground-muted py-6 text-center">{t('dataSource.history.noMatch')}</p>
      ) : phone ? (
        <div className="space-y-2">
          {jobs.map(j => (
            <JobCard key={j.id} j={j} expanded={open === j.id} onToggle={() => setOpen(open === j.id ? null : j.id)} />
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-start text-xs text-foreground-muted">
              <tr className="border-b border-border-default">
                <th className="px-2 py-2 font-medium w-8" />
                <th className="px-2 py-2 font-medium">{t('dataSource.history.columns.when')}</th>
                <th className="px-2 py-2 font-medium">{t('dataSource.history.columns.source')}</th>
                <th className="px-2 py-2 font-medium">{t('dataSource.history.columns.status')}</th>
                <th className="px-2 py-2 font-medium text-end">{t('dataSource.history.columns.rows')}</th>
                <th className="px-2 py-2 font-medium text-end text-green-700 dark:text-green-400">{t('dataSource.history.columns.new')}</th>
                <th className="px-2 py-2 font-medium text-end text-blue-700 dark:text-blue-400">{t('dataSource.history.columns.updated')}</th>
                <th className="px-2 py-2 font-medium text-end text-red-500">{t('dataSource.history.columns.skipped')}</th>
                <th className="px-2 py-2 font-medium">{t('dataSource.history.columns.duration')}</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map(j => {
                const expanded = open === j.id
                const d = duration(j.created_at, j.finished_at, t)
                return (
                  <Fragment key={j.id}>
                    <tr className="border-b border-border-default/60 hover:bg-surface-secondary/40 cursor-pointer" onClick={() => setOpen(expanded ? null : j.id)}>
                      <td className="px-2 py-2 text-foreground-muted">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          aria-label={expanded ? t('dataSource.history.hideRows') : t('dataSource.history.showRows')}
                          onClick={e => (e.stopPropagation(), setOpen(expanded ? null : j.id))}
                          className="inline-flex"
                        >
                          {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </button>
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-foreground-muted">{when(j.created_at, tz)}</td>
                      <td className="px-2 py-2">
                        <span className="inline-flex items-center gap-1">
                          {sourceLabel(j.source, t)}
                          {j.source === 'google_sheet' && j.spreadsheet_id && (
                            <a
                              href={sheetUrl(j.spreadsheet_id)}
                              target="_blank"
                              rel="noreferrer"
                              onClick={e => e.stopPropagation()}
                              className="text-accent-500 hover:underline"
                              aria-label={t('dataSource.history.openSheet')}
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <JobBadge status={j.status} errors={j.error_count} />
                      </td>
                      <td className="px-2 py-2 text-end tabular-nums">
                        {j.processed_rows}/{j.total_rows}
                      </td>
                      <td className="px-2 py-2 text-end tabular-nums">{j.created_count}</td>
                      <td className="px-2 py-2 text-end tabular-nums">{j.updated_count}</td>
                      <td className="px-2 py-2 text-end tabular-nums">
                        {j.error_count > 0 ? <Badge tone="red">{j.error_count}</Badge> : <span className="text-foreground-muted">0</span>}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap text-foreground-muted">{d ?? (j.status === 'running' ? t('dataSource.history.runningNow') : '-')}</td>
                    </tr>
                    {expanded && (
                      <tr className="bg-surface-secondary/40 border-b border-border-default/60">
                        <td colSpan={9} className="px-3 py-3">
                          <JobDetail id={j.id} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {!loading && !error && <InfiniteFooter shown={jobs.length} control={list} noun={t('dataSource.history.noun')} />}
    </Section>
  )
}

function JobCard({ j, expanded, onToggle }: { j: ImportJob; expanded: boolean; onToggle: () => void }) {
  const t = useTranslations('admin.core')
  const tz = useStoreConfig().region?.timeZone
  const d = duration(j.created_at, j.finished_at, t)
  const Chevron = expanded ? ChevronDown : ChevronRight
  return (
    <div className="rounded-xl border border-border-default text-sm">
      <button type="button" aria-expanded={expanded} onClick={onToggle} className="block w-full space-y-1.5 p-3 text-start">
        <span className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
            <Chevron className="h-4 w-4 shrink-0 text-foreground-muted" />
            {when(j.created_at, tz)}
          </span>
          <JobBadge status={j.status} errors={j.error_count} />
        </span>
        <span className="block text-xs text-foreground-muted">
          {sourceLabel(j.source, t)} · {d ?? (j.status === 'running' ? t('dataSource.history.runningNow') : '-')}
        </span>
        <span className="block text-xs tabular-nums text-foreground-secondary">
          {t('dataSource.history.rowsCount', { done: j.processed_rows, total: j.total_rows })} · {t('dataSource.history.newCount', { count: j.created_count })} · {t('dataSource.history.updatedCount', { count: j.updated_count })} ·{' '}
          <span className={j.error_count > 0 ? 'text-red-500' : ''}>{t('dataSource.history.skippedCount', { count: j.error_count })}</span>
        </span>
      </button>
      {j.source === 'google_sheet' && j.spreadsheet_id && (
        <a href={sheetUrl(j.spreadsheet_id)} target="_blank" rel="noreferrer" className="flex items-center gap-1 px-3 pb-3 text-xs text-accent-500 hover:underline">
          {t('dataSource.history.openSheet')} <ExternalLink className="w-3 h-3" />
        </a>
      )}
      {expanded && (
        <div className="border-t border-border-default bg-surface-secondary/40 p-3">
          <JobDetail id={j.id} />
        </div>
      )}
    </div>
  )
}

function Filter<T extends string>({ options, value, onChange, label }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-xs text-foreground-muted">{label}</span>
      <div className="flex w-fit max-w-full flex-wrap gap-1 p-1 bg-surface-elevated border border-border-default rounded-lg">
        {options.map(o => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={`px-2.5 py-1 max-md:min-h-control text-xs font-medium rounded-md ${value === o.id ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

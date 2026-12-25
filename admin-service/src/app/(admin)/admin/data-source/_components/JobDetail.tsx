'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Badge, Banner, type Tone } from '@/components/admin/kit/core'
import { ExportButton } from '@/components/admin/export/ExportButton'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { LoadingLines } from '@/components/admin/kit/skeleton'
import { ACTIVE, Progress, rowRef, useJob, type ImportJob, type RowResult } from './shared'

const GROUPS: { outcome: RowResult['outcome']; tone: Tone }[] = [
  { outcome: 'error', tone: 'red' },
  { outcome: 'warning', tone: 'amber' },
  { outcome: 'created', tone: 'green' },
  { outcome: 'updated', tone: 'blue' },
  { outcome: 'deleted', tone: 'red' },
]

/** One import's live progress and its rows grouped by outcome, with an Export of the row results (problem rows preselected). */
export default function JobDetail({ id }: { id: string }) {
  const t = useTranslations('admin.core')
  const { job, error, loading } = useJob(id)
  if (loading)
    return (
      <div className="py-2">
        <LoadingLines lines={3} />
      </div>
    )
  if (error || !job) return <p className="[overflow-wrap:anywhere] text-sm text-red-500 py-2">{error || t('dataSource.job.notFound')}</p>
  return <JobBody job={job} />
}

function JobBody({ job }: { job: ImportJob }) {
  const t = useTranslations('admin.core')
  const tc = useTranslations('common')
  const groupLabels: Record<RowResult['outcome'], string> = {
    error: tc('status.failed'),
    warning: t('dataSource.job.warnings'),
    created: t('dataSource.job.created'),
    updated: t('dataSource.job.updated'),
    deleted: t('dataSource.job.removed'),
  }
  const rows = useMemo(() => job.row_results ?? [], [job.row_results])
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const r of rows) c[r.outcome] = (c[r.outcome] ?? 0) + 1
    return c
  }, [rows])
  const firstOpen = GROUPS.find(g => g.outcome === 'error' && counts.error)?.outcome ?? GROUPS.find(g => counts[g.outcome])?.outcome ?? null
  // Until the user picks a group, follow the results (a running job has none yet).
  const [picked, setOpen] = useState<RowResult['outcome'] | null | undefined>(undefined)
  const open = picked === undefined ? firstOpen : picked
  const [q, setQ] = useState('')
  const active = ACTIVE.has(job.status)
  const img = job.image_progress as { total?: number; fetched?: number; failed?: number }
  const problems = (counts.error ?? 0) + (counts.warning ?? 0)
  const shown = open
    ? rows
        .filter(r => r.outcome === open)
        .filter(r => !q || `${r.sku ?? ''} ${r.message ?? ''}`.toLowerCase().includes(q.toLowerCase()))
    : []
  const { shown: page, pager } = usePagedRows(shown, 10, `${open}|${q}`)

  return (
    <div className="space-y-3">
      {active && (
        <div className="space-y-1">
          <p className="text-xs text-foreground-muted">
            {job.status === 'pending' ? t('dataSource.job.queued') : t('dataSource.job.importing')}
          </p>
          <Progress done={job.processed_rows} total={job.total_rows} />
        </div>
      )}
      {job.last_error && <Banner ok={false}>{job.last_error}</Banner>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="text-green-700 dark:text-green-400">{t('dataSource.job.createdCount', { count: job.created_count })}</span>
        <span className="text-blue-700 dark:text-blue-400">{t('dataSource.job.updatedCount', { count: job.updated_count })}</span>
        <span className="text-red-500">{t('dataSource.job.failedCount', { count: job.error_count })}</span>
        {(img.total ?? 0) > 0 && (
          <span className="text-foreground-muted">
            {t('dataSource.job.images', { done: img.fetched ?? 0, total: img.total ?? 0 })}
            {img.failed ? ` ${t('dataSource.job.imagesFailed', { count: img.failed })}` : ''}
          </span>
        )}
        {rows.length > 0 && !active && (
          <span className="ms-auto">
            <ExportButton
              exportKey="data-source.job-rows"
              query={`job=${job.id}`}
              filters={{ outcomes: problems > 0 ? ['error', 'warning'] : GROUPS.map(g => g.outcome) }}
            />
          </span>
        )}
      </div>

      {rows.length === 0 ? (
        !active && !job.last_error && <p className="text-sm text-foreground-muted">{t('dataSource.job.noRows')}</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('dataSource.job.byOutcome')}>
            {GROUPS.filter(g => counts[g.outcome]).map(g => (
              <button
                key={g.outcome}
                type="button"
                role="tab"
                aria-selected={open === g.outcome}
                onClick={() => setOpen(open === g.outcome ? null : g.outcome)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 max-md:min-h-control text-xs ${open === g.outcome ? 'border-accent-500 bg-accent-500/10 text-foreground' : 'border-border-default text-foreground-muted hover:text-foreground'}`}
              >
                {groupLabels[g.outcome]} <Badge tone={g.tone}>{counts[g.outcome]}</Badge>
              </button>
            ))}
          </div>
          {open && (
            <div className="space-y-2">
              {(counts[open] ?? 0) > 10 && (
                <input
                  value={q}
                  onChange={e => setQ(e.target.value)}
                  placeholder={t('dataSource.job.filterPlaceholder')}
                  aria-label={t('dataSource.job.filterRows')}
                  className="w-full sm:w-72 rounded-lg border border-border-default bg-surface px-3 py-1.5 max-md:h-control text-sm text-foreground"
                />
              )}
              <div className="overflow-x-auto rounded-lg border border-border-default">
                <table className="w-full text-xs">
                  <thead className="bg-surface-secondary text-start text-foreground-muted">
                    <tr>
                      <th className="px-2 py-1.5 font-medium whitespace-nowrap">{t('dataSource.job.where')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('dataSource.job.sku')}</th>
                      <th className="px-2 py-1.5 font-medium">{t('dataSource.job.detail')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {page.map((r, i) => (
                      <tr key={i} className="border-t border-border-default/60 align-top">
                        <td className="px-2 py-1.5 whitespace-nowrap text-foreground-muted">{rowRef(r, t)}</td>
                        <td className="px-2 py-1.5 font-mono text-foreground">{r.sku ?? '-'}</td>
                        <td className="px-2 py-1.5 text-foreground-secondary break-words">{r.message ?? (r.outcome === 'created' ? t('dataSource.job.newProduct') : tc('status.saved'))}</td>
                      </tr>
                    ))}
                    {shown.length === 0 && (
                      <tr>
                        <td colSpan={3} className="px-2 py-3 text-center text-foreground-muted">
                          {t('dataSource.job.noMatch')}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <Pager control={pager} noun={t('dataSource.job.rowsNoun')} className="pt-1" />
            </div>
          )}
        </>
      )}
    </div>
  )
}

'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { ChevronRight, CircleStop, ListChecks, RotateCcw } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import { ActionButton } from '@/components/admin/kit/actions'
import RowActions from '@/components/admin/RowActions'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import { useActionToast } from '@/components/admin/kit/toast'
import { PipelineView } from '@controller/components/admin/ecom/pipeline/PipelineView'
import type { InfraSummary, QueueJob } from '@controller/lib/infrastructure/load'
import { FlagshipBadge } from '@controller/components/admin/ecom/cells'
import { ago } from './format'
import SetupCheckCard from './SetupCheckCard'

type Filter = 'active' | 'failed' | 'all'

// i18n-keys: controller.console.infrastructure.badge.*
export function jobBadge(j: QueueJob): { key: string; label: string; tone: Tone } {
  if (j.status === 'failed')
    return j.stopped ? { key: 'cancelled', label: 'Cancelled', tone: 'muted' } : j.rolledBack ? { key: 'rolledBack', label: 'Rolled back', tone: 'red' } : { key: 'failed', label: 'Failed', tone: 'red' }
  if (j.stuck) return { key: 'stuck', label: 'Stuck', tone: 'amber' }
  return j.status === 'running' ? { key: 'running', label: 'Running', tone: 'blue' } : { key: 'pending', label: 'Pending', tone: 'muted' }
}

async function post(url: string, body: unknown, offline: string): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { ok: res.ok, data: await res.json().catch(() => ({})) }
  } catch {
    return { ok: false, data: { error: offline } }
  }
}

function JobRow({ job, open, onToggle }: { job: QueueJob; open: boolean; onToggle: () => void }) {
  const t = useTranslations('controller.console')
  const tc = useTranslations('common')
  const fmt = createFormatters(useLocale())
  const router = useRouter()
  const toast = useActionToast()
  const [from, setFrom] = useState(job.step)
  const [running, setRunning] = useState({ retry: false, cancel: false })
  const badge = jobBadge(job)
  const nextTry = job.nextAttemptAt && job.status !== 'failed' ? fmt.date(job.nextAttemptAt, { hour: 'numeric', minute: 'numeric', second: 'numeric' }) : ''

  const retry = async (fromStep?: string) => {
    const r = await post(`/api/admin/ecom/infrastructure/jobs/${job.id}/retry`, fromStep && fromStep !== job.step ? { fromStep } : {}, t('infrastructure.jobs.networkError'))
    if (r.ok) toast.success(t('infrastructure.jobs.retrying', { slug: job.slug, step: String(r.data.resumedFrom ?? job.step) }))
    else toast.error(r.data.error || t('infrastructure.jobs.retryFailed'))
    router.refresh()
  }
  const cancel = async () => {
    const r = await post(`/api/admin/ecom/infrastructure/jobs/${job.id}/cancel`, {}, t('infrastructure.jobs.networkError'))
    if (r.ok) toast.success(t('infrastructure.jobs.cancelled', { slug: job.slug }))
    else toast.error(r.data.error || t('infrastructure.jobs.cancelFailed'))
    router.refresh()
  }
  const run = async (which: 'retry' | 'cancel', fn: () => Promise<void>) => {
    setRunning(r => ({ ...r, [which]: true }))
    try {
      await fn()
    } finally {
      setRunning(r => ({ ...r, [which]: false }))
    }
  }

  return (
    <li className="min-w-0">
      <div className="flex flex-wrap items-start gap-3 px-4 py-3">
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={t(open ? 'infrastructure.jobs.hideSteps' : 'infrastructure.jobs.showSteps', { slug: job.slug })} className="relative max-md:hit-44 mt-0.5 rounded p-0.5 text-foreground-muted hover:bg-surface-secondary">
          <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/tenants/${job.tenantId}?tab=provisioning`} className="min-w-0 break-words font-medium text-foreground hover:text-accent-600">
              {job.name}
            </Link>
            <span className={badgeCls(badge.tone)}>{t(`infrastructure.badge.${badge.key}`)}</span>
            <span className="min-w-0 break-words text-xs text-foreground-muted">
              {job.slug}
              {job.plan ? ` · ${job.plan}` : ''}
            </span>
          </div>
          <p className="mt-0.5 break-words text-sm text-foreground-secondary">
            {t.rich(job.status === 'failed' ? 'infrastructure.jobs.stoppedAt' : nextTry ? 'infrastructure.jobs.atNextTry' : 'infrastructure.jobs.at', {
              step: job.stepLabel,
              b: chunks => <span className="font-medium text-foreground">{chunks}</span>,
              muted: chunks => <span className="text-foreground-muted">{chunks}</span>,
              attempts: job.attempts,
              started: ago(t, job.stepStartedAt),
              updated: ago(t, job.updatedAt),
              time: nextTry,
            })}
          </p>
          {job.lastError && <p className="mt-1 line-clamp-2 break-words text-xs text-red-600 dark:text-red-400" title={job.lastError}>{job.lastError}</p>}
        </div>
        <RowActions
          className="shrink-0"
          actions={[
            {
              key: 'retry',
              label: t('infrastructure.jobs.retry'),
              icon: RotateCcw,
              hidden: !job.canRetry,
              busy: running.retry,
              onSelect: () => run('retry', () => retry()),
              confirm: { title: t('infrastructure.jobs.retryTitle', { slug: job.slug }), message: t('infrastructure.jobs.retryMessage', { step: job.stepLabel }), confirmLabel: t('infrastructure.jobs.retry') },
            },
            {
              key: 'cancel',
              label: tc('actions.cancel'),
              icon: CircleStop,
              danger: true,
              hidden: !job.canCancel,
              busy: running.cancel,
              onSelect: () => run('cancel', cancel),
              confirm: {
                title: t('infrastructure.jobs.cancelTitle', { slug: job.slug }),
                message: t('infrastructure.jobs.cancelMessage', { step: job.stepLabel }),
                confirmLabel: t('infrastructure.jobs.cancelBuild'),
                cancelLabel: t('infrastructure.jobs.keepIt'),
                variant: 'danger',
              },
            },
          ]}
        />
      </div>
      {open && (
        <div className="space-y-4 border-t border-border-default bg-surface px-4 py-4">
          {job.canRetry && job.retrySteps.length > 1 && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-0 text-xs text-foreground-muted">
                <span className="mb-1 block">{t('infrastructure.jobs.retryEarlier')}</span>
                <AdminSelect sm className="w-64 max-w-full" value={from} onChange={setFrom} options={job.retrySteps.map(s => ({ value: s.id, label: s.label }))} />
              </label>
              <ActionButton
                action={{
                  label: t('infrastructure.jobs.retryFromHere'),
                  icon: RotateCcw,
                  disabled: from === job.step,
                  onClick: () => retry(from),
                  confirm: { title: t('infrastructure.jobs.retryEarlierTitle', { slug: job.slug }), message: t('infrastructure.jobs.retryEarlierMessage', { step: job.retrySteps.find(s => s.id === from)?.label ?? from }), confirmLabel: t('infrastructure.jobs.retry') },
                }}
              />
            </div>
          )}
          <PipelineView tenantId={job.tenantId} />
        </div>
      )}
    </li>
  )
}

/** Pending, running and failed builds (each store's latest), with their step timelines and the operator actions. Jeffi Stores
 *  is listed above them: the release pipeline deploys it, so it never has a build here. */
export default function ProvisioningPanel({ jobs, flagship = null }: { jobs: QueueJob[]; flagship?: InfraSummary['flagship'] }) {
  const t = useTranslations('controller.console')
  const counts = useMemo(() => ({ active: jobs.filter(j => j.status !== 'failed').length, failed: jobs.filter(j => j.status === 'failed').length }), [jobs])
  const [filter, setFilter] = useState<Filter>(counts.active || !counts.failed ? 'active' : 'failed')
  const [open, setOpen] = useState<string | null>(null)
  const shown = jobs.filter(j => (filter === 'all' ? true : filter === 'active' ? j.status !== 'failed' : j.status === 'failed'))

  return (
    <div className="space-y-4">
      <SetupCheckCard />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<Filter>
          ariaLabel={t('infrastructure.jobs.filterLabel')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'active', label: t('infrastructure.jobs.inProgress', { count: counts.active }) },
            { value: 'failed', label: t('infrastructure.jobs.failedCount', { count: counts.failed }) },
            { value: 'all', label: t('infrastructure.jobs.allCount', { count: jobs.length }) },
          ]}
        />
        <p className="text-xs text-foreground-muted">{t('infrastructure.jobs.latestNote')}</p>
      </div>
      {flagship && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-border-default bg-surface-elevated px-4 py-3 text-sm">
          <Link href={`/instances/${flagship.id}`} className="font-medium text-accent-600 hover:underline">
            {flagship.name}
          </Link>
          <FlagshipBadge />
          <span className="text-foreground-muted">{t('infrastructure.jobs.flagshipNote')}</span>
        </div>
      )}
      {shown.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-5 w-5" />}
          title={filter === 'failed' ? t('infrastructure.jobs.noFailed') : filter === 'active' ? t('infrastructure.jobs.nothingBuilding') : t('infrastructure.jobs.noBuilds')}
          body={t('infrastructure.jobs.emptyBody')}
        />
      ) : (
        <ul className="divide-y divide-border-default overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
          {shown.map(j => (
            // Keyed on the step too: after a refresh moves the job on, the row (and its "from step") starts over.
            <JobRow key={`${j.id}:${j.step}:${j.status}`} job={j} open={open === j.id} onToggle={() => setOpen(o => (o === j.id ? null : j.id))} />
          ))}
        </ul>
      )}
    </div>
  )
}

'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronRight, CircleStop, ListChecks, RotateCcw } from 'lucide-react'
import Select from '@/components/ui/Select'
import { ActionButton } from '@/components/admin/kit/actions'
import RowActions from '@/components/admin/RowActions'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import { EmptyState } from '@/components/admin/kit/states'
import { badgeCls, type Tone } from '@/components/admin/kit/tones'
import { useActionToast } from '@/components/admin/kit/toast'
import { PipelineView } from '@controller/components/admin/ecom/pipeline/PipelineView'
import type { QueueJob } from '@controller/lib/infrastructure/load'
import { ago } from './format'

type Filter = 'active' | 'failed' | 'all'

export function jobBadge(j: QueueJob): { label: string; tone: Tone } {
  if (j.status === 'failed') return j.stopped ? { label: 'Cancelled', tone: 'muted' } : j.rolledBack ? { label: 'Rolled back', tone: 'red' } : { label: 'Failed', tone: 'red' }
  if (j.stuck) return { label: 'Stuck', tone: 'amber' }
  return j.status === 'running' ? { label: 'Running', tone: 'blue' } : { label: 'Pending', tone: 'muted' }
}

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return { ok: res.ok, data: await res.json().catch(() => ({})) }
  } catch {
    return { ok: false, data: { error: 'Network error' } }
  }
}

function JobRow({ job, open, onToggle }: { job: QueueJob; open: boolean; onToggle: () => void }) {
  const router = useRouter()
  const toast = useActionToast()
  const [from, setFrom] = useState(job.step)
  const [running, setRunning] = useState({ retry: false, cancel: false })
  const badge = jobBadge(job)

  const retry = async (fromStep?: string) => {
    const r = await post(`/api/admin/ecom/infrastructure/jobs/${job.id}/retry`, fromStep && fromStep !== job.step ? { fromStep } : {})
    if (r.ok) toast.success(`Retrying ${job.slug} from ${r.data.resumedFrom ?? job.step}`)
    else toast.error(r.data.error || 'Retry failed')
    router.refresh()
  }
  const cancel = async () => {
    const r = await post(`/api/admin/ecom/infrastructure/jobs/${job.id}/cancel`, {})
    if (r.ok) toast.success(`Cancelled the build for ${job.slug}`)
    else toast.error(r.data.error || 'Cancel failed')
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
        <button type="button" onClick={onToggle} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the steps of ${job.slug}`} className="mt-0.5 rounded p-0.5 text-foreground-muted hover:bg-surface-secondary">
          <ChevronRight className={`h-4 w-4 transition-transform ${open ? 'rotate-90' : ''}`} />
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/tenants/${job.tenantId}?tab=provisioning`} className="font-medium text-foreground hover:text-accent-600">
              {job.name}
            </Link>
            <span className={badgeCls(badge.tone)}>{badge.label}</span>
            <span className="text-xs text-foreground-muted">
              {job.slug}
              {job.plan ? ` · ${job.plan}` : ''}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-foreground-secondary">
            {job.status === 'failed' ? 'Stopped at' : 'At'} <span className="font-medium text-foreground">{job.stepLabel}</span>
            <span className="text-foreground-muted">
              {' '}
              · attempt {job.attempts} · step started {ago(job.stepStartedAt)} · updated {ago(job.updatedAt)}
              {job.nextAttemptAt && job.status !== 'failed' ? ` · next try ${new Date(job.nextAttemptAt).toLocaleTimeString('en-IN')}` : ''}
            </span>
          </p>
          {job.lastError && <p className="mt-1 line-clamp-2 break-words text-xs text-red-600 dark:text-red-400" title={job.lastError}>{job.lastError}</p>}
        </div>
        <RowActions
          className="shrink-0"
          actions={[
            {
              key: 'retry',
              label: 'Retry',
              icon: RotateCcw,
              hidden: !job.canRetry,
              busy: running.retry,
              onSelect: () => run('retry', () => retry()),
              confirm: { title: `Retry ${job.slug}?`, message: `The job goes back in the queue at "${job.stepLabel}" and keeps everything it already built.`, confirmLabel: 'Retry' },
            },
            {
              key: 'cancel',
              label: 'Cancel',
              icon: CircleStop,
              danger: true,
              hidden: !job.canCancel,
              busy: running.cancel,
              onSelect: () => run('cancel', cancel),
              confirm: {
                title: `Cancel the build for ${job.slug}?`,
                message: `It stops at "${job.stepLabel}" (a step in flight gets up to a minute to finish). A cancelled build can't be resumed: deprovision the store from its page or let its owner set it up again. Nothing it built is removed.`,
                confirmLabel: 'Cancel build',
                cancelLabel: 'Keep it',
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
                <span className="mb-1 block">Retry from an earlier step</span>
                <Select size="sm" className="w-64 max-w-full" value={from} onChange={setFrom} options={job.retrySteps.map(s => ({ value: s.id, label: s.label }))} />
              </label>
              <ActionButton
                action={{
                  label: 'Retry from here',
                  icon: RotateCcw,
                  disabled: from === job.step,
                  onClick: () => retry(from),
                  confirm: { title: `Retry ${job.slug} from an earlier step?`, message: `Every step from "${job.retrySteps.find(s => s.id === from)?.label ?? from}" runs again. Steps that already built something skip what exists.`, confirmLabel: 'Retry' },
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

/** Pending, running and failed builds (each store's latest), with their step timelines and the operator actions. */
export default function ProvisioningPanel({ jobs }: { jobs: QueueJob[] }) {
  const counts = useMemo(() => ({ active: jobs.filter(j => j.status !== 'failed').length, failed: jobs.filter(j => j.status === 'failed').length }), [jobs])
  const [filter, setFilter] = useState<Filter>(counts.active || !counts.failed ? 'active' : 'failed')
  const [open, setOpen] = useState<string | null>(null)
  const shown = jobs.filter(j => (filter === 'all' ? true : filter === 'active' ? j.status !== 'failed' : j.status === 'failed'))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<Filter>
          ariaLabel="Jobs to show"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'active', label: `In progress (${counts.active})` },
            { value: 'failed', label: `Failed (${counts.failed})` },
            { value: 'all', label: `All (${jobs.length})` },
          ]}
        />
        <p className="text-xs text-foreground-muted">Each store’s latest build. Retry and Cancel ask for your passkey or authenticator code.</p>
      </div>
      {shown.length === 0 ? (
        <EmptyState
          icon={<ListChecks className="h-5 w-5" />}
          title={filter === 'failed' ? 'No failed builds' : filter === 'active' ? 'Nothing is being built' : 'No builds in the queue'}
          body="A build appears here while a store is being provisioned, and stays if it fails."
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

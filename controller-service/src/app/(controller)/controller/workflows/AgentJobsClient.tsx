'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Eye } from 'lucide-react'
import IconButton from '@/components/ui/IconButton'
import { api, btnGhost } from '@/components/admin/kit/core'
import { Card } from '@/components/admin/kit/layout'
import { ListBusy } from '@/components/admin/kit/list-busy'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import AdminSelect from '@/components/admin/AdminSelect'
import type { InputSpec, JobStatus } from '@controller/lib/outreach/agent/types'
import { JOB_STATUSES } from '@controller/lib/outreach/agent/types'
import { API, slugLabel } from './shared'
import { useOutreachText } from './outreach-text'
import AddJobs from './AddJobs'
import JobDetailClient, { JobStatusChip } from './JobDetailClient'

export type JobListRow = {
  id: string
  status: JobStatus
  outcome: string | null
  source: string
  source_ref: string | null
  due_at: string
  created_at: string
  ended_at: string | null
  contact: { id: string; name: string | null; phone_last4: string }
  inputs: Record<string, unknown>
}
type Page = { rows: JobListRow[]; total: number; page: number; pageSize: number }

/** An agent's jobs: filters, the table with paging, adding jobs, and a job's detail. No ?page in the URL. */
export default function AgentJobsClient({
  agentId, agentStatus, inputs, outcomes, canWrite,
}: {
  agentId: string
  agentStatus: string
  inputs: Record<string, InputSpec>
  outcomes: string[]
  canWrite: boolean
}) {
  const tx = useTranslations('controller.console')
  const tc = useTranslations('common')
  const text = useOutreachText()
  const [status, setStatus] = useState<JobStatus | ''>('')
  const [outcome, setOutcome] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<Page | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [openJob, setOpenJob] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [tick, setTick] = useState(0)
  // The request on screen; a newer one in flight dims the rows.
  const reqKey = `${agentId}|${status}|${outcome}|${page}|${tick}`
  const [loadedKey, setLoadedKey] = useState('')

  useEffect(() => {
    let live = true
    const p = new URLSearchParams({ page: String(page) })
    if (status) p.set('status', status)
    if (outcome) p.set('outcome', outcome)
    api<Page>(`${API}/agents/${agentId}/jobs?${p}`).then(({ ok, data: d }) => {
      if (!live) return
      setLoadedKey(reqKey)
      if (!ok) return setError(d.error || tx('outreach.agentJobs.loadFailed'))
      setError(null)
      setData(d)
    })
    return () => {
      live = false
    }
  }, [reqKey, agentId, status, outcome, page, tick, tx])

  const refresh = useCallback(() => setTick(t => t + 1), [])
  const pick = (s: JobStatus | '') => {
    setStatus(cur => (cur === s ? '' : s))
    setPage(1)
  }

  if (openJob) return <JobDetailClient jobId={openJob} onBack={() => { setOpenJob(null); refresh() }} />

  const rows = data?.rows ?? []
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1

  return (
    <div className="space-y-5 max-md:space-y-4">
      <Card
        title={tx('outreach.agentJobs.title')}
        hint={tx('outreach.agentJobs.hint')}
        action={
          <button type="button" className={btnGhost} aria-expanded={adding} disabled={!canWrite} onClick={() => setAdding(a => !a)}>
            {adding ? tc('actions.close') : tx('outreach.agentJobs.addJobs')}
          </button>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={tx('outreach.agentJobs.filterStatus')}>
            <SegmentedControl ariaLabel={tx('outreach.agentJobs.jobStatus')} value={status || null} onChange={pick} options={JOB_STATUSES.map(s => ({ value: s, label: text.jobStatus(s) }))} />
            {!!status && (
              <button type="button" className="px-2 text-xs text-foreground-muted underline max-md:min-h-11" onClick={() => pick('')}>
                {tc('actions.clear')}
              </button>
            )}
            <AdminSelect ariaLabel={tx('outreach.agentJobs.filterOutcome')} className="sm:max-w-[14rem] ms-auto" value={outcome} onChange={v => { setOutcome(v); setPage(1) }} options={[{ value: '', label: tx('outreach.agentJobs.anyOutcome') }, ...outcomes.map(o => ({ value: o, label: slugLabel(o) }))]} />
          </div>

          {error && <p className="break-words text-sm text-red-600 dark:text-red-400">{error}</p>}
          <ListBusy nav={false} busy={loadedKey !== reqKey} dim={!!data}>
            {!data && !error && <div className="h-32 rounded-lg bg-surface-secondary animate-pulse" />}
            {data && !rows.length && <p className="text-sm text-foreground-muted py-6 text-center">{tx('outreach.agentJobs.empty')}</p>}
            {data && !!rows.length && (
              <div className="space-y-3">
                <div className="overflow-x-auto rounded-xl border border-border-default">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-start text-xs text-foreground-muted border-b border-border-default [&>th]:font-medium">
                        <th className="px-3 py-2">{tx('outreach.agentJobs.created')}</th>
                        <th className="px-3 py-2">{tx('outreach.agentJobs.contact')}</th>
                        <th className="px-3 py-2">{tx('outreach.agentJobs.status')}</th>
                        <th className="px-3 py-2">{tx('outreach.agentJobs.outcome')}</th>
                        <th className="px-3 py-2">{tx('outreach.agentJobs.source')}</th>
                        <th className="px-3 py-2">{tx('outreach.agentJobs.dueEnded')}</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(j => (
                        <tr key={j.id} className="border-t border-border-default/60">
                          <td className="px-3 py-2 whitespace-nowrap">{text.when(j.created_at)}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="font-medium text-foreground">{j.contact.name || '-'}</span>
                            <span className="ms-1.5 tabular-nums text-xs text-foreground-muted">{`••${j.contact.phone_last4}`}</span>
                          </td>
                          <td className="px-3 py-2"><JobStatusChip status={j.status} /></td>
                          <td className="px-3 py-2 text-xs">{slugLabel(j.outcome)}</td>
                          <td className="px-3 py-2 text-xs">{text.source(j.source)}</td>
                          <td className="px-3 py-2 whitespace-nowrap text-xs">{text.when(j.ended_at ?? j.due_at)}</td>
                          <td className="px-3 py-2 text-end">
                            <IconButton icon={Eye} label={tx('outreach.agentJobs.openJob', { name: j.contact.name || j.contact.phone_last4 })} onClick={() => setOpenJob(j.id)} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between text-xs text-foreground-muted">
                  <span>{tx('outreach.agentJobs.total', { count: data.total.toLocaleString('en-IN') })}</span>
                  <div className="flex items-center gap-2">
                    <button type="button" className={btnGhost} disabled={page <= 1} onClick={() => setPage(page - 1)}>
                      {tx('outreach.actions.previous')}
                    </button>
                    <span>{`${page} / ${pages}`}</span>
                    <button type="button" className={btnGhost} disabled={page >= pages} onClick={() => setPage(page + 1)}>
                      {tc('actions.next')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </ListBusy>
        </div>
      </Card>

      {adding && <AddJobs agentId={agentId} agentStatus={agentStatus} inputs={inputs} canWrite={canWrite} onCreated={refresh} onOpenJob={setOpenJob} />}
    </div>
  )
}

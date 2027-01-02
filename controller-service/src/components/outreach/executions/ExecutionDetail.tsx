'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { Eye, Repeat2, RefreshCw, Trash2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { ActionCorner, api, Badge, btnGhost, Table, type Col } from '@/components/admin/kit/core'
import { ConfirmDialog } from '@/components/admin/kit/dialog'
import { Card } from '@/components/admin/kit/layout'
import { useActionToast } from '@/components/admin/kit/toast'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'
import IconButton from '@/components/ui/IconButton'
import SlackButton from '@controller/components/slack/SlackButton'
import { LookIcon, LookNote, useOwnCard, valueSize, valueStyle } from '@controller/components/controller/own-card'
import { withPhone } from '@controller/app/(controller)/controller/workflows/shared'
import { RUN_STATUS_TONE, runPath, type RunListRow } from '../workflows/types'
import { useRunText } from '../runs/run-text'
import { textKey } from '../workflows/node-text'
import { versionName } from '../workflows/version-name'
import { useExecText } from './exec-text'
import { EXEC_API, EXEC_STATUS_TONE, isActiveExec, type ExecutionDetailData, type ExecutionRow } from './types'

const SKIP_REASON: Record<string, string> = {
  duplicate_or_open: 'Already has an open run of this workflow',
  already_running: 'Already has an open run of this workflow',
  opted_out: 'Opted out or suppressed',
  not_test_number: "Not one of the program's test numbers",
  bad_phone: 'Not a valid phone number',
  invalid: 'Invalid row',
  not_published: 'Workflow not published',
  not_active: 'The workflow is paused',
  not_found: 'The workflow was not found',
  no_trigger: 'The published version has no trigger',
  node_missing: 'The start step is not in the published version',
}
export const skipReason = (r: string) => SKIP_REASON[r] ?? r

/** One progress figure; in an area it draws the name, size, colour and tint chosen for it. */
function ExecStat({ label, value }: { label: string; value: React.ReactNode }) {
  const { look, attrs } = useOwnCard()
  return (
    <dl {...attrs} className="min-w-0 break-words rounded-lg bg-surface-secondary px-2 py-1.5">
      <dd className={`${valueSize(look, 'text-sm', 'text-xs', 'text-base')} font-semibold text-foreground`} style={valueStyle(look)}>{value}</dd>
      <dt className="text-[11px] text-foreground-muted">
        <LookIcon look={look} />
        {label}
        <LookNote look={look} />
      </dt>
      {look?.after}
    </dl>
  )
}

/** One execution: its progress, its runs (open one for the graph and step log), Cancel and Delete. */
export default function ExecutionDetail({ executionId, onClose, onChanged, onOpen }: { executionId: string; onClose: () => void; onChanged?: () => void; onOpen?: (id: string) => void }) {
  const te = useTranslations('controller.workflows.executions')
  const tr = useTranslations('controller.workflows.runs')
  const tw = useTranslations('controller.workflows')
  const rt = useRunText()
  const words = useExecText()
  const canWrite = useCanWrite('ecom_outreach:write')
  const toast = useActionToast()
  const [d, setD] = useState<ExecutionDetailData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ask, setAsk] = useState<'cancel' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const [stale, setStale] = useState(false)
  const hasData = useRef(false)

  const load = useCallback(async () => {
    const { ok, data } = await api<ExecutionDetailData>(`${EXEC_API}/${executionId}`)
    if (!ok) {
      if (hasData.current) return setStale(true)
      return setError(data.error || te('detail.loadFailed'))
    }
    hasData.current = true
    setError(null)
    setStale(false)
    setD(data)
  }, [executionId, te])
  const status = d?.execution.status
  const active = !status || isActiveExec(status)
  useEffect(() => {
    load()
    if (!active) return
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [load, active])
  async function again() {
    setBusy(true)
    const { ok, data } = await api<{ execution: ExecutionRow }>(`${EXEC_API}/${executionId}/again`, { method: 'POST' })
    setBusy(false)
    if (!ok) return toast.error(data.error || te('detail.againFailed'))
    const t = words.startedToast(data.execution, te('toast.started'))
    toast[t.kind](t.text)
    onOpen?.(data.execution.id)
  }
  async function cancel() {
    setBusy(true)
    const { ok, data } = await api(`${EXEC_API}/${executionId}/cancel`, { method: 'POST' })
    setBusy(false)
    if (!ok) return toast.error(data.error || te('detail.cancelFailed'))
    toast.success(te('detail.cancelled'))
    await load()
    onChanged?.()
  }
  async function remove() {
    setBusy(true)
    const { ok, data } = await api(`${EXEC_API}/${executionId}`, { method: 'DELETE' })
    setBusy(false)
    if (!ok) return toast.error(data.error || te('detail.deleteFailed'))
    toast.success(te('detail.deleted'))
    onChanged?.()
    onClose()
  }

  const closeBtn = <IconButton icon={X} label={te('detail.close')} onClick={onClose} />
  if (error) return <Card title={te('detail.title')} action={closeBtn}><p className="text-sm text-red-600 dark:text-red-400">{error}</p></Card>
  if (!d) return <div className="h-48 animate-pulse rounded-xl border border-border-default bg-surface-elevated" />

  const e = d.execution
  const open = isActiveExec(e.status)
  const onlyRun = e.mode === 'test' && d.runs.length === 1 ? d.runs[0] : null
  const c = e.counts
  const runCols: Col<RunListRow>[] = [
    { key: 'subject', label: te('columns.subject'), render: r => <Link href={runPath(r.id)} className="text-sm font-medium text-foreground hover:underline max-md:relative max-md:hit-44">{withPhone(r.subject?.label ?? r.contact?.name, r.contact?.phone) || r.id.slice(0, 8)}</Link> },
    { key: 'status', label: te('columns.status'), render: r => <Badge tone={RUN_STATUS_TONE[r.status] ?? 'muted'}>{rt.status(r.status)}</Badge> },
    { key: 'started', label: te('columns.started'), render: r => rt.when(r.started_at), sort: r => r.started_at },
    { key: 'outcome', label: te('columns.outcome'), wrap: true, render: r => r.outcome ?? (r.error ? <span className="text-red-600 [overflow-wrap:anywhere] dark:text-red-400">{r.error}</span> : '-') },
    { key: 'open', label: '', render: r => <IconButton icon={Eye} label={te('detail.openRun')} href={runPath(r.id)} /> },
  ]
  const skipped = e.skipped ?? []
  // i18n-keys: controller.workflows.executions.skipReason.*
  const reason = (r: string) => (te.has(`skipReason.${textKey(r)}`) ? te(`skipReason.${textKey(r)}`) : skipReason(r))
  // i18n-keys: controller.workflows.executions.detail.*
  const hint = () => {
    const key = `detail.${e.mode === 'test' ? 'test' : 'production'}Hint`
    const when = rt.when(e.startedAt ?? e.createdAt)
    return e.version != null ? te(`${key}Version`, { version: versionName(e.version, tw), when }) : te(key, { when })
  }
  // `started` counts every subject tried; those that could not start (listed below) never got a run.
  const stats: [string, string, React.ReactNode][] = [
    ['started', te('detail.started'), te('detail.startedValue', { started: Math.max(0, e.started - (e.skippedCount ?? 0)), total: e.total })],
    ['running', te('detail.running'), c.running],
    ['waiting', te('detail.waiting'), c.waiting],
    ['completed', te('detail.completed'), c.completed],
    ['failed', te('detail.failed'), c.failed],
    ['cancelled', te('detail.cancelledRuns'), c.cancelled],
  ]

  return (
    <div className="space-y-4" data-testid="execution-detail" data-share-root="">
      <Card
        title={<Link href={`/workflows/${e.workflowId}`} className="break-words hover:underline">{e.workflowName}</Link>}
        hint={<>{e.dry && <span className="md:hidden">{te('dryRun')} · </span>}{hint()}</>}
        action={
          // On a phone one status and Open run stay; the rest are rows of "…".
          <div className="flex flex-wrap items-center gap-2 max-md:flex-nowrap max-md:gap-1.5">
            {e.dry && <span className="max-md:hidden"><Badge tone="muted">{te('dryRun')}</Badge></span>}
            <Badge tone={EXEC_STATUS_TONE[e.status]}>{words.status(e.status)}</Badge>
            <ActionCorner className="flex items-center gap-2 max-md:gap-1.5" primary={onlyRun && <Link href={runPath(onlyRun.id)} className={`${btnGhost} md:order-first`}>{te('detail.openRun')}</Link>}>
              {canWrite && onOpen && <IconButton icon={Repeat2} label={te('detail.runAgain')} disabled={busy} onClick={again} />}
              <SlackButton title={`${e.workflowName}: ${words.status(e.status)}`} />
              <IconButton icon={RefreshCw} label={te('detail.refresh')} onClick={load} />
              {canWrite && open && (
                <button type="button" className={btnGhost} disabled={busy} onClick={() => setAsk('cancel')}>
                  {te('detail.cancel')}
                </button>
              )}
              {canWrite && <IconButton icon={Trash2} label={te('detail.delete')} variant="danger" disabled={busy} onClick={() => setAsk('delete')} />}
              {closeBtn}
            </ActionCorner>
          </div>
        }
      >
        <WidgetArea area="console.workflows.execution.kpis" className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3 lg:grid-cols-6">
          {stats.map(([k, label, v]) => (
            <ExecStat key={k} label={label} value={v} />
          ))}
        </WidgetArea>
        <p className="mt-3 break-words text-xs text-foreground-muted">
          {[e.source.kind === 'list' ? te('detail.listSource', { name: e.source.listName ?? e.source.listId ?? '' }) : te('rows', { count: e.total }), e.scheduledAt ? te('detail.scheduled', { when: rt.when(e.scheduledAt) }) : null, e.repeat && e.repeat !== 'none' ? words.repeat(e.repeat) : null, e.createdBy ? te('detail.by', { name: e.createdBy }) : null].filter(Boolean).join(' · ')}
        </p>
        {stale && <p className="mt-2 text-xs text-foreground-muted">{te('detail.stale')}</p>}
        {e.error && <p role="alert" className="mt-3 break-words rounded-lg bg-red-50 px-3 py-2 text-sm font-medium text-red-700 dark:bg-red-900/20 dark:text-red-300">{e.error}</p>}
      </Card>
      <ConfirmDialog
        open={ask === 'cancel'}
        variant="danger"
        title={te('detail.cancel')}
        message={te('detail.cancelMessage')}
        confirmLabel={te('detail.confirmCancel')}
        cancelLabel={te('detail.keepRunning')}
        onClose={yes => {
          setAsk(null)
          if (yes) cancel()
        }}
      />
      <ConfirmDialog
        open={ask === 'delete'}
        variant="danger"
        title={te('detail.delete')}
        message={te('detail.deleteMessage')}
        confirmLabel={te('detail.confirmDelete')}
        onClose={yes => {
          setAsk(null)
          if (yes) remove()
        }}
      />

      {(e.skippedCount ?? 0) > 0 && (
        <Card title={te('detail.couldNotStart', { count: e.skippedCount! })} hint={te('detail.leftOut')}>
          <ul className="space-y-1 break-words text-sm text-amber-700 dark:text-amber-300">
            {skipped.map((s, i) => (
              <li key={i}>
                <span className="font-medium">{te('detail.row', { number: s.row + 1 })}</span>{s.label ? ` · ${s.label}` : ''}{` · ${reason(s.reason)}`}
              </li>
            ))}
          </ul>
          {(e.skippedCount ?? 0) > skipped.length && <p className="mt-2 text-xs text-foreground-muted">{te('detail.showingFirst', { count: skipped.length })}</p>}
        </Card>
      )}

      <Card title={te('detail.runsTitle')} hint={te('detail.runsHint')}>
        {d.runsTotal > d.runs.length && (
          <p className="mb-2 text-xs text-foreground-muted">
            {te('detail.showingNewest', { shown: d.runs.length, total: d.runsTotal })}{' '}
            <Link href={`/workflows?tab=runs&executionId=${e.id}`} className="text-accent-500 hover:underline">{te('detail.seeAll')}</Link>
          </p>
        )}
        <Table rows={d.runs} cols={runCols} rowKey={r => r.id} empty={te('detail.noRuns')} noun={tr('noun')} />
      </Card>
    </div>
  )
}
